import type { StartedRabbitMQContainer } from "@testcontainers/rabbitmq";
import type { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as ready } from "@/app/api/v1/health/ready/route";
import { closeMongo, getDb, withTransaction } from "@/infrastructure/mongo";
import { startMongoReplSet } from "@/infrastructure/testing/mongo";
import { startRabbitMq } from "@/infrastructure/testing/rabbitmq";
import { logger } from "@/lib/logger";
import { OUTBOX_COLLECTION, recordEvent, type OutboxEntry } from "./outbox";
import { startEvents, type Events } from "./start";

const savedEnv = { ...process.env };
let replSet: MongoMemoryReplSet;
let rabbit: StartedRabbitMQContainer;
let events: Events | undefined;

beforeAll(async () => {
  [replSet, rabbit] = await Promise.all([startMongoReplSet(), startRabbitMq()]);
  process.env.MONGODB_URI = replSet.getUri();
  process.env.MONGODB_DB = "test";
}, 180_000);

afterEach(async () => {
  await events?.stop();
  events = undefined;
  vi.restoreAllMocks();
});

afterAll(async () => {
  await closeMongo();
  await replSet?.stop();
  await rabbit?.stop();
  process.env = savedEnv;
});

const record = (type: string) =>
  withTransaction((session) => recordEvent(session, { type, data: {} }));

const pending = async () =>
  (await getDb())
    .collection<OutboxEntry>(OUTBOX_COLLECTION)
    .countDocuments({ publishedAt: { $exists: false } });

const readyStatus = async () =>
  (await ready(new Request("http://localhost/api/v1/health/ready"))).status;

describe("eventos al arrancar la API", () => {
  it("lleva un evento registrado hasta el handler y, al parar, deja de publicar", async () => {
    const handler = vi.fn(async () => {});
    events = await startEvents({
      url: rabbit.getAmqpUrl(),
      handlers: { "thing.created": handler },
    });
    await vi.waitFor(() => expect(events?.isConnected()).toBe(true), { timeout: 30_000 });
    // La cola y su binding se declaran después de conectar.
    await new Promise((resolve) => setTimeout(resolve, 1000));

    await record("thing.created");

    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1), { timeout: 15_000 });
    await events?.stop();
    await record("thing.created");
    await new Promise((resolve) => setTimeout(resolve, 4000));
    expect(await pending()).toBe(1);
  }, 90_000);

  it("con el bus caído arranca igual, ready responde 200 y el evento queda pendiente", async () => {
    events = await startEvents({ url: "amqp://guest:guest@127.0.0.1:1" });

    await record("thing.created");

    expect(events?.isConnected()).toBe(false);
    expect(await readyStatus()).toBe(200);
    expect(await pending()).toBeGreaterThan(0);
  }, 60_000);

  it.each([
    ["sin RABBITMQ_URL", undefined],
    ["con una RABBITMQ_URL que no es válida", "esto no es una url"],
  ])("%s avisa en el log, no arranca y la API atiende", async (_case, url) => {
    const warn = vi.spyOn(logger, "warn");
    delete process.env.RABBITMQ_URL;

    events = await startEvents({ url });

    expect(events).toBeUndefined();
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain("esto no es");
    expect(await readyStatus()).toBe(200);
  });
});
