import type { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeMongo, getDb, withTransaction } from "@/infrastructure/mongo";
import { runWithCorrelationId } from "@/lib/request-context";
import { OUTBOX_COLLECTION, recordEvent, type OutboxEntry } from "./outbox";
import { startMongoReplSet } from "@/infrastructure/testing/mongo";

const savedEnv = { ...process.env };
let replSet: MongoMemoryReplSet;

beforeAll(async () => {
  replSet = await startMongoReplSet();
  process.env.MONGODB_URI = replSet.getUri();
  process.env.MONGODB_DB = "test";
}, 60_000);

afterAll(async () => {
  await closeMongo();
  await replSet.stop();
  process.env = savedEnv;
});

beforeEach(async () => {
  const db = await getDb();
  await db.collection("changes").deleteMany({});
  await db.collection(OUTBOX_COLLECTION).deleteMany({});
});

async function outbox() {
  const db = await getDb();
  return db.collection<OutboxEntry>(OUTBOX_COLLECTION).find().toArray();
}

async function saveChangeWithEvent() {
  const db = await getDb();
  await withTransaction(async (session) => {
    await db.collection("changes").insertOne({ name: "a" }, { session });
    await recordEvent(session, { type: "thing.created", data: { thingId: "1" } });
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("recordEvent", () => {
  it("guarda el cambio y el evento con un sobre CloudEvents 1.0, pendiente de publicar", async () => {
    await saveChangeWithEvent();

    const db = await getDb();
    expect(await db.collection("changes").countDocuments()).toBe(1);

    const [entry, ...rest] = await outbox();
    expect(rest).toEqual([]);
    expect(entry.event).toEqual({
      specversion: "1.0",
      id: entry._id,
      source: "projects-service",
      type: "thing.created",
      time: entry.createdAt.toISOString(),
      correlationid: expect.stringMatching(UUID),
      data: { thingId: "1" },
    });
    expect(entry._id).toMatch(UUID);
    expect(entry).not.toHaveProperty("publishedAt");
  });

  it("no guarda ni el cambio ni el evento si la transacción falla", async () => {
    const db = await getDb();

    const failing = withTransaction(async (session) => {
      await db.collection("changes").insertOne({ name: "a" }, { session });
      await recordEvent(session, { type: "thing.created", data: {} });
      throw new Error("boom");
    });

    await expect(failing).rejects.toThrow("boom");
    expect(await db.collection("changes").countDocuments()).toBe(0);
    expect(await outbox()).toEqual([]);
  });

  it("usa el id de correlación de la petición en curso", async () => {
    await runWithCorrelationId("request-123", saveChangeWithEvent);

    expect((await outbox())[0].event.correlationid).toBe("request-123");
  });

  it("genera un id de correlación nuevo para cada evento sin petición", async () => {
    await saveChangeWithEvent();
    await saveChangeWithEvent();

    const [first, second] = await outbox();
    expect(first.event.correlationid).toMatch(UUID);
    expect(second.event.correlationid).not.toBe(first.event.correlationid);
  });

  it("rechaza una sesión sin transacción y no guarda nada", async () => {
    const db = await getDb();

    await expect(
      db.client.withSession((session) => recordEvent(session, { type: "thing.created", data: {} })),
    ).rejects.toThrow("transaction");
    expect(await outbox()).toEqual([]);
  });
});
