import type { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeMongo } from "@/infrastructure/mongo";
import { metrics } from "@/lib/metrics";
import { GET } from "./route";
import { startMongo } from "@/infrastructure/testing/mongo";

const savedEnv = { ...process.env };
const ask = () =>
  GET(
    new Request("http://localhost/api/v1/health/ready", {
      headers: { "X-Correlation-Id": "abc-1" },
    }),
  );

let server: MongoMemoryServer | undefined;

beforeEach(() => {
  process.env.MONGODB_DB = "test";
  process.env.MONGODB_TIMEOUT_MS = "500";
});

afterEach(async () => {
  await closeMongo();
  await server?.stop();
  server = undefined;
});

afterAll(() => {
  process.env = savedEnv;
});

describe("GET /api/v1/health/ready", () => {
  it("responde 200 si MongoDB responde, sin exigir token", async () => {
    server = await startMongo();
    process.env.MONGODB_URI = server.getUri();

    const res = await ask();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  }, 60_000);

  it("responde 503 problem+json si MongoDB deja de responder", async () => {
    server = await startMongo();
    process.env.MONGODB_URI = server.getUri();
    expect((await ask()).status).toBe(200);

    await server.stop();
    const res = await ask();
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(res.headers.get("Content-Type")).toBe("application/problem+json");
    expect(body).toMatchObject({
      status: 503,
      detail: "Dependencies not available: mongodb.",
      correlationId: "abc-1",
    });
  }, 60_000);

  it("responde 503 si nunca ha habido conexión con MongoDB", async () => {
    process.env.MONGODB_URI = "mongodb://127.0.0.1:1";

    expect((await ask()).status).toBe(503);
  });

  it("no cuenta sus consultas en las métricas de uso", async () => {
    process.env.MONGODB_URI = "mongodb://127.0.0.1:1";
    metrics.requests.reset();
    await ask();

    expect((await metrics.requests.get()).values).toEqual([]);
  });
});
