import type { StartedRabbitMQContainer } from "@testcontainers/rabbitmq";
import { connect, type Channel, type ConfirmChannel } from "amqplib";
import type { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeMongo, getDb } from "@/infrastructure/mongo";
import { startMongoReplSet } from "@/infrastructure/testing/mongo";
import { startRabbitMq } from "@/infrastructure/testing/rabbitmq";
import { currentCorrelationId } from "@/lib/request-context";
import { EXCHANGE, startBus, type Bus } from "./bus";
import {
  createConsumer,
  DEAD_LETTER_QUEUE,
  QUEUE,
  type Consumer,
  type EventHandler,
} from "./consumer";
import { PROCESSED_COLLECTION } from "./processed";

const savedEnv = { ...process.env };
let replSet: MongoMemoryReplSet;
let rabbit: StartedRabbitMQContainer;
let bus: Bus | undefined;
let consumer: Consumer | undefined;

beforeAll(async () => {
  [replSet, rabbit] = await Promise.all([startMongoReplSet(), startRabbitMq()]);
  process.env.MONGODB_URI = replSet.getUri();
  process.env.MONGODB_DB = "test";
}, 180_000);

afterAll(async () => {
  await closeMongo();
  await replSet?.stop();
  await rabbit?.stop();
  process.env = savedEnv;
});

// Las colas son durables y conservan sus bindings: se borran para que cada test empiece de cero.
beforeEach(async () => {
  const db = await getDb();
  await db.collection(PROCESSED_COLLECTION).deleteMany({});
  await db.collection("effects").deleteMany({});
  await withChannel(async (channel) => {
    await channel.deleteQueue(QUEUE);
    await channel.deleteQueue(DEAD_LETTER_QUEUE);
  });
});

afterEach(async () => {
  await stopService();
});

async function withChannel<T>(operation: (channel: Channel) => Promise<T>): Promise<T> {
  const connection = await connect(rabbit.getAmqpUrl());
  try {
    return await operation(await connection.createChannel());
  } finally {
    await connection.close();
  }
}

const eventually = (assertion: () => Promise<void> | void) =>
  vi.waitFor(assertion, { timeout: 30_000, interval: 100 });

async function startService(handlers: Record<string, EventHandler>) {
  consumer = createConsumer({ handlers });
  let ready = false;
  bus = await startBus({
    url: rabbit.getAmqpUrl(),
    setups: [consumer.setup, async () => void (ready = true)],
    initialDelayMs: 100,
    maxDelayMs: 500,
  });
  await eventually(() => expect(ready).toBe(true));
}

async function stopService() {
  await consumer?.stop();
  await bus?.close();
  consumer = undefined;
  bus = undefined;
}

const envelope = (id: string, extra: object = {}) => ({
  specversion: "1.0",
  id,
  source: "test",
  type: "thing.created",
  data: { id },
  ...extra,
});

/** Espera la confirmación: sin ella, cerrar la conexión puede descartar lo publicado. */
async function withConfirm(send: (channel: ConfirmChannel) => void) {
  const connection = await connect(rabbit.getAmqpUrl());
  try {
    const channel = await connection.createConfirmChannel();
    send(channel);
    await channel.waitForConfirms();
  } finally {
    await connection.close();
  }
}

/** Publica en el exchange común, como otro microservicio. */
async function publish(event: object & { type?: string }) {
  await withConfirm((channel) => {
    channel.publish(EXCHANGE, event.type ?? "thing.created", Buffer.from(JSON.stringify(event)));
  });
}

/** Deja un mensaje en nuestra cola sin pasar por los bindings. */
async function sendToQueue(content: string) {
  await withConfirm((channel) => {
    channel.sendToQueue(QUEUE, Buffer.from(content));
  });
}

const messagesIn = (queue: string) =>
  withChannel(async (channel) => (await channel.checkQueue(queue)).messageCount);

async function deadLettered(count: number): Promise<string[]> {
  await eventually(async () => expect(await messagesIn(DEAD_LETTER_QUEUE)).toBe(count));
  return withChannel(async (channel) => {
    const contents = [];
    for (let i = 0; i < count; i++) {
      const message = await channel.get(DEAD_LETTER_QUEUE, { noAck: true });
      if (message) contents.push(message.content.toString());
    }
    return contents;
  });
}

const UUID = /^[0-9a-f-]{36}$/;

const effects = async () => (await getDb()).collection("effects");

/** Handler con un efecto en MongoDB, dentro de la transacción que recibe. */
const applyEffect: EventHandler = async (event, session) => {
  await (await effects()).insertOne({ eventId: event.id }, { session });
};

describe("consumidor", () => {
  it("entrega el evento a su handler, con su correlationid, y lo retira de la cola", async () => {
    const seen: unknown[] = [];
    await startService({
      "thing.created": async (event) => {
        seen.push({ event, correlationId: currentCorrelationId() });
      },
    });

    await publish(envelope("1", { correlationid: "request-123" }));

    await eventually(() => expect(seen).toHaveLength(1));
    expect(seen[0]).toEqual({
      event: envelope("1", { correlationid: "request-123" }),
      correlationId: "request-123",
    });
    await stopService();
    expect(await messagesIn(QUEUE)).toBe(0);
    expect(await messagesIn(DEAD_LETTER_QUEUE)).toBe(0);
  }, 60_000);

  it.each([
    ["sin correlationid", {}],
    ["con un correlationid no válido", { correlationid: "no válido\n" }],
  ])(
    "procesa un evento %s con uno nuevo",
    async (_case, extra) => {
      const seen: (string | undefined)[] = [];
      await startService({
        "thing.created": async (event) => {
          seen.push(event.correlationid, currentCorrelationId());
        },
      });

      await publish(envelope("1", extra));

      await eventually(() => expect(seen).toHaveLength(2));
      expect(seen[0]).toMatch(UUID);
      expect(seen[1]).toBe(seen[0]);
    },
    60_000,
  );

  it("procesa al arrancar lo publicado mientras estaba apagado", async () => {
    const handler = vi.fn(async () => {});
    await startService({ "thing.created": handler });
    await stopService();

    await publish(envelope("1"));
    expect(handler).not.toHaveBeenCalled();
    await startService({ "thing.created": handler });

    await eventually(() => expect(handler).toHaveBeenCalledTimes(1));
  }, 60_000);

  it("manda a la DLQ sin procesar lo que no es un CloudEvent 1.0 válido", async () => {
    const handler = vi.fn(async () => {});
    await startService({ "thing.created": handler });
    const invalid = [
      "esto no es JSON",
      "null",
      JSON.stringify(envelope("")),
      JSON.stringify({ ...envelope("1"), source: undefined }),
      JSON.stringify({ ...envelope("1"), specversion: "0.3" }),
      JSON.stringify({ ...envelope("1"), type: 7 }),
    ];

    for (const content of invalid) await sendToQueue(content);

    expect(await deadLettered(invalid.length)).toEqual(invalid);
    expect(handler).not.toHaveBeenCalled();
  }, 60_000);

  it.each(["thing.unknown", "toString"])(
    "manda a la DLQ un evento válido de tipo %s, que no sabe procesar",
    async (type) => {
      const handler = vi.fn(async () => {});
      await startService({ "thing.created": handler });
      const content = JSON.stringify(envelope("1", { type }));

      await sendToQueue(content);

      expect(await deadLettered(1)).toEqual([content]);
      expect(handler).not.toHaveBeenCalled();
    },
    60_000,
  );

  it("si el handler falla manda el evento a la DLQ y sigue con los siguientes", async () => {
    const processed: string[] = [];
    await startService({
      "thing.created": async (event) => {
        if (event.id === "broken") throw new Error("boom");
        processed.push(event.id);
      },
    });

    await publish(envelope("broken"));
    await publish(envelope("2"));

    expect(await deadLettered(1)).toEqual([JSON.stringify(envelope("broken"))]);
    await eventually(() => expect(processed).toEqual(["2"]));
  }, 60_000);

  it("vuelve a consumir cuando el bus se recupera de una caída", async () => {
    const handler = vi.fn(async () => {});
    await startService({ "thing.created": handler });

    await rabbit.exec(["rabbitmqctl", "stop_app"]);
    try {
      await eventually(() => expect(bus?.isConnected()).toBe(false));
    } finally {
      await rabbit.exec(["rabbitmqctl", "start_app"]);
    }
    await eventually(() => expect(bus?.isConnected()).toBe(true));
    await publish(envelope("1"));

    await eventually(() => expect(handler).toHaveBeenCalledTimes(1));
  }, 120_000);
});

describe("consumidor con eventos repetidos", () => {
  /** Publica un marcador y espera a que se procese: lo anterior en la cola ya está atendido. */
  async function drain() {
    await publish(envelope("marker"));
    await eventually(async () =>
      expect(await (await effects()).countDocuments({ eventId: "marker" })).toBe(1),
    );
  }

  const applied = async (eventId: string) => (await effects()).countDocuments({ eventId });

  it("aplica los efectos una sola vez y retira el repetido, también tras reiniciar", async () => {
    await startService({ "thing.created": applyEffect });
    await publish(envelope("1"));
    await publish(envelope("1"));
    await eventually(async () => expect(await applied("1")).toBe(1));
    await stopService();
    await startService({ "thing.created": applyEffect });

    await publish(envelope("1"));
    await drain();

    expect(await applied("1")).toBe(1);
    await stopService();
    expect(await messagesIn(QUEUE)).toBe(0);
    expect(await messagesIn(DEAD_LETTER_QUEUE)).toBe(0);
  }, 60_000);

  it("procesa dos eventos con el mismo id si vienen de distinto source", async () => {
    await startService({ "thing.created": applyEffect });

    await publish(envelope("1", { source: "service-a" }));
    await publish(envelope("1", { source: "service-b" }));

    await eventually(async () => expect(await applied("1")).toBe(2));
  }, 60_000);

  it("aplica una sola vez dos copias entregadas al mismo tiempo", async () => {
    let finished = 0;
    const slow: EventHandler = async (event, session) => {
      await applyEffect(event, session);
      await new Promise((resolve) => setTimeout(resolve, 500));
      finished++;
    };
    await startService({ "thing.created": slow });
    const other = createConsumer({ handlers: { "thing.created": slow } });
    const otherBus = await startBus({ url: rabbit.getAmqpUrl(), setups: [other.setup] });
    try {
      await eventually(async () =>
        withChannel(async (channel) => {
          expect((await channel.checkQueue(QUEUE)).consumerCount).toBe(2);
        }),
      );

      await publish(envelope("1"));
      await publish(envelope("1"));

      await eventually(() => expect(finished).toBeGreaterThanOrEqual(1));
      await new Promise((resolve) => setTimeout(resolve, 2000));
    } finally {
      await other.stop();
      await otherBus.close();
    }
    expect(await applied("1")).toBe(1);
    await stopService();
    expect(await messagesIn(QUEUE)).toBe(0);
    expect(await messagesIn(DEAD_LETTER_QUEUE)).toBe(0);
  }, 60_000);

  it("si el handler falla no quedan ni sus efectos ni la marca", async () => {
    let fail = true;
    await startService({
      "thing.created": async (event, session) => {
        await applyEffect(event, session);
        if (fail) throw new Error("boom");
      },
    });
    await publish(envelope("1"));
    await deadLettered(1);
    expect(await applied("1")).toBe(0);

    fail = false;
    await publish(envelope("1"));

    await eventually(async () => expect(await applied("1")).toBe(1));
  }, 60_000);

  it("si se corta antes de retirar el mensaje, al volver no repite los efectos", async () => {
    let calls = 0;
    await startService({
      "thing.created": async (event, session) => {
        calls++;
        await applyEffect(event, session);
        await bus?.close(); // la transacción se cierra bien, pero el ack ya no llega
      },
    });
    await publish(envelope("1"));
    await eventually(async () => expect(await applied("1")).toBe(1));
    await stopService();
    expect(await messagesIn(QUEUE)).toBe(1);

    await startService({ "thing.created": applyEffect });
    await drain();

    expect(calls).toBe(1);
    expect(await applied("1")).toBe(1);
    await stopService();
    expect(await messagesIn(QUEUE)).toBe(0);
  }, 60_000);

  it("guarda la marca con un índice que la borra a las 24 horas", async () => {
    await startService({ "thing.created": applyEffect });
    await publish(envelope("1"));
    await eventually(async () => expect(await applied("1")).toBe(1));

    const indexes = await (await getDb()).collection(PROCESSED_COLLECTION).indexes();
    expect(indexes).toContainEqual(
      expect.objectContaining({ key: { processedAt: 1 }, expireAfterSeconds: 86_400 }),
    );
  }, 60_000);
});
