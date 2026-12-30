import type { StartedRabbitMQContainer } from "@testcontainers/rabbitmq";
import { connect, type Channel, type ConfirmChannel } from "amqplib";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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

let rabbit: StartedRabbitMQContainer;
let bus: Bus | undefined;
let consumer: Consumer | undefined;

beforeAll(async () => {
  rabbit = await startRabbitMq();
}, 180_000);

afterAll(async () => {
  await rabbit?.stop();
});

// Las colas son durables y conservan sus bindings: se borran para que cada test empiece de cero.
beforeEach(async () => {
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
