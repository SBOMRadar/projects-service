import type { StartedRabbitMQContainer } from "@testcontainers/rabbitmq";
import { connect, type ChannelModel } from "amqplib";
import type { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeMongo, getDb, withTransaction } from "@/infrastructure/mongo";
import { startRabbitMq } from "@/infrastructure/testing/rabbitmq";
import { metrics } from "@/lib/metrics";
import { EXCHANGE, startBus, type Bus } from "./bus";
import { OUTBOX_COLLECTION, recordEvent, type OutboxEntry } from "./outbox";
import { createRelay, type Relay } from "./relay";
import { startMongoReplSet } from "@/infrastructure/testing/mongo";

const QUEUE = "test.relay";
const savedEnv = { ...process.env };
let replSet: MongoMemoryReplSet;
let rabbit: StartedRabbitMQContainer;
let bus: Bus | undefined;
let relay: Relay | undefined;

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

beforeEach(async () => {
  await (await outbox()).deleteMany({});
  // Cola que recibe todo lo publicado. Es durable: sobrevive a las caídas que simulan los tests.
  await withChannel(async (channel) => {
    await channel.assertExchange(EXCHANGE, "topic", { durable: true });
    await channel.assertQueue(QUEUE, { durable: true });
    await channel.bindQueue(QUEUE, EXCHANGE, "#");
    await channel.purgeQueue(QUEUE);
  });
});

afterEach(async () => {
  await relay?.stop();
  await bus?.close();
  relay = undefined;
  bus = undefined;
});

async function withChannel<T>(
  operation: (channel: Awaited<ReturnType<ChannelModel["createChannel"]>>) => Promise<T>,
) {
  const connection = await connect(rabbit.getAmqpUrl());
  try {
    return await operation(await connection.createChannel());
  } finally {
    await connection.close();
  }
}

async function outbox() {
  return (await getDb()).collection<OutboxEntry>(OUTBOX_COLLECTION);
}

const pending = async () => (await outbox()).countDocuments({ publishedAt: { $exists: false } });

async function record(...types: string[]) {
  for (const type of types) {
    await withTransaction((session) => recordEvent(session, { type, data: { n: type } }));
  }
}

async function received() {
  return withChannel(async (channel) => {
    const messages = [];
    for (;;) {
      const message = await channel.get(QUEUE, { noAck: true });
      if (!message) return messages;
      messages.push(message);
    }
  });
}

async function startRelay() {
  relay = createRelay({ intervalMs: 200 });
  bus = await startBus({
    url: rabbit.getAmqpUrl(),
    setups: [relay.setup],
    initialDelayMs: 100,
    maxDelayMs: 500,
  });
}

async function rabbitmqctl(command: "stop_app" | "start_app") {
  const { exitCode, output } = await rabbit.exec(["rabbitmqctl", command]);
  if (exitCode !== 0) throw new Error(output);
}

const eventually = (assertion: () => Promise<void> | void) =>
  vi.waitFor(assertion, { timeout: 30_000, interval: 100 });

describe("relay con el bus", () => {
  it("publica en menos de 10 s el sobre tal cual, persistente y con su type como routing key", async () => {
    relay = createRelay(); // con el intervalo por defecto
    bus = await startBus({ url: rabbit.getAmqpUrl(), setups: [relay.setup] });
    await record("thing.created");
    const [entry] = await (await outbox()).find().toArray();

    await vi.waitFor(async () => expect(await pending()).toBe(0), { timeout: 10_000 });

    const [message, ...rest] = await received();
    expect(rest).toEqual([]);
    expect(JSON.parse(message.content.toString())).toEqual(entry.event);
    expect(message.fields.routingKey).toBe("thing.created");
    expect(message.properties).toMatchObject({
      contentType: "application/cloudevents+json",
      deliveryMode: 2,
      messageId: entry._id,
    });
  }, 60_000);

  it("publica al arrancar lo que quedó pendiente, del más antiguo al más reciente", async () => {
    await record("thing.first", "thing.second", "thing.third");

    await startRelay();

    await eventually(async () => expect(await pending()).toBe(0));
    expect((await received()).map((m) => m.fields.routingKey)).toEqual([
      "thing.first",
      "thing.second",
      "thing.third",
    ]);
  }, 60_000);

  it("con el bus caído deja los eventos pendientes y los publica cuando vuelve", async () => {
    await startRelay();
    await eventually(() => expect(bus?.isConnected()).toBe(true));
    await rabbitmqctl("stop_app");
    try {
      await eventually(() => expect(bus?.isConnected()).toBe(false));
      await record("thing.created");
      await new Promise((resolve) => setTimeout(resolve, 1000));
      expect(await pending()).toBe(1);
    } finally {
      await rabbitmqctl("start_app");
    }

    await eventually(async () => expect(await pending()).toBe(0));
    expect(await received()).toHaveLength(1);
  }, 120_000);

  it("crea el índice que borra los publicados al cabo de un día", async () => {
    await record("thing.created");
    await startRelay();
    await eventually(async () => expect(await pending()).toBe(0));

    const indexes = await (await outbox()).indexes();
    expect(indexes).toContainEqual(
      expect.objectContaining({ key: { publishedAt: 1 }, expireAfterSeconds: 86_400 }),
    );
  }, 60_000);
});

/** Conexión simulada: permite decidir qué contesta el bus a cada evento. */
function fakeModel(answer: (type: string) => "ack" | "nack" | "silence") {
  const published: string[] = [];
  const model = {
    on: () => {},
    createConfirmChannel: async () => ({
      on: () => {},
      close: async () => {},
      publish(
        _exchange: string,
        type: string,
        _content: Buffer,
        _options: object,
        done: (error: Error | null) => void,
      ) {
        published.push(type);
        const result = answer(type);
        if (result === "ack") setImmediate(() => done(null));
        if (result === "nack") setImmediate(() => done(new Error("nack")));
        return true;
      },
    }),
  } as unknown as ChannelModel;
  return { model, published };
}

describe("relay cuando un envío no se confirma", () => {
  it.each(["nack", "silence"] as const)(
    "con %s deja ese evento pendiente, publica los demás y lo reintenta con el mismo id",
    async (failure) => {
      metrics.eventsPublished.reset();
      await record("thing.first", "thing.broken", "thing.third");
      let broken = true;
      const fake = fakeModel((type) => (broken && type === "thing.broken" ? failure : "ack"));
      relay = createRelay({ intervalMs: 100, confirmTimeoutMs: 200 });

      await relay.setup(fake.model);

      await eventually(async () => expect(await pending()).toBe(1));
      const [stuck] = await (await outbox()).find({ publishedAt: { $exists: false } }).toArray();
      expect(stuck.event.type).toBe("thing.broken");

      const published = async () =>
        Object.fromEntries(
          (await metrics.eventsPublished.get()).values.map((v) => [v.labels.result, v.value]),
        );
      expect((await published()).ok).toBe(2);
      expect((await published()).failed).toBeGreaterThanOrEqual(1);

      broken = false;
      await eventually(async () => expect(await pending()).toBe(0));
      expect(fake.published.filter((type) => type === "thing.first")).toHaveLength(1);
      expect((await (await outbox()).findOne({ "event.type": "thing.broken" }))?._id).toBe(
        stuck._id,
      );
    },
    60_000,
  );
});
