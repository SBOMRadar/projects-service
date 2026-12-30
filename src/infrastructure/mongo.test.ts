import type { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeMongo, getDb, pingMongo } from "./mongo";
import { startMongo } from "@/infrastructure/testing/mongo";

const savedEnv = { ...process.env };
let server: MongoMemoryServer;

beforeAll(async () => {
  server = await startMongo();
}, 60_000);

afterAll(async () => {
  await server.stop();
  process.env = savedEnv;
});

beforeEach(() => {
  process.env.MONGODB_URI = server.getUri();
  process.env.MONGODB_DB = "test";
  process.env.MONGODB_TIMEOUT_MS = "500";
});

afterEach(async () => {
  await closeMongo();
});

describe("getDb", () => {
  it("se conecta a la base de datos indicada y permite operar con ella", async () => {
    const db = await getDb();
    await db.collection("things").insertOne({ name: "a" });

    expect(db.databaseName).toBe("test");
    expect(await db.collection("things").countDocuments()).toBe(1);
  });

  it("reutiliza la misma conexión entre llamadas", async () => {
    const first = await getDb();
    const second = await getDb();

    expect(second.client).toBe(first.client);
  });

  it("falla con un error normal si falta MONGODB_URI", async () => {
    delete process.env.MONGODB_URI;

    await expect(getDb()).rejects.toThrow("MONGODB_URI");
  });

  it("no guarda en caché un fallo de conexión: reintenta en la siguiente llamada", async () => {
    process.env.MONGODB_URI = "mongodb://127.0.0.1:1";
    await expect(getDb()).rejects.toThrow();

    process.env.MONGODB_URI = server.getUri();
    expect((await getDb()).databaseName).toBe("test");
  });

  it("respeta MONGODB_TIMEOUT_MS: con la base caída falla pronto, no a los 30 s", async () => {
    process.env.MONGODB_URI = "mongodb://127.0.0.1:1";
    const started = Date.now();

    await expect(getDb()).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(3000);
  });
});

describe("pingMongo", () => {
  it("responde si MongoDB está disponible", async () => {
    await expect(pingMongo()).resolves.toBeUndefined();
  });
});
