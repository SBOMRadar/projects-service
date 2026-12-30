import type { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeMongo, getDb, withTransaction } from "./mongo";
import { startMongoReplSet } from "@/infrastructure/testing/mongo";

// Las transacciones solo existen en un replica set; el resto de tests usa un servidor suelto.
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
  await db.collection("events").deleteMany({});
});

async function counts() {
  const db = await getDb();
  return [
    await db.collection("changes").countDocuments(),
    await db.collection("events").countDocuments(),
  ];
}

describe("withTransaction", () => {
  it("confirma las dos escrituras y devuelve el resultado de la operación", async () => {
    const db = await getDb();

    const result = await withTransaction(async (session) => {
      await db.collection("changes").insertOne({ name: "a" }, { session });
      await db.collection("events").insertOne({ name: "a" }, { session });
      return "done";
    });

    expect(result).toBe("done");
    expect(await counts()).toEqual([1, 1]);
  });

  it("deshace todo y propaga el error si la operación falla", async () => {
    const db = await getDb();

    const failing = withTransaction(async (session) => {
      await db.collection("changes").insertOne({ name: "a" }, { session });
      await db.collection("events").insertOne({ name: "a" }, { session });
      throw new Error("boom");
    });

    await expect(failing).rejects.toThrow("boom");
    expect(await counts()).toEqual([0, 0]);
  });
});
