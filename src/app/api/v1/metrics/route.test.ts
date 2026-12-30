import type { MongoMemoryReplSet } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { OUTBOX_COLLECTION, recordEvent } from "@/infrastructure/events/outbox";
import { closeMongo, getDb, withTransaction } from "@/infrastructure/mongo";
import { startMongoReplSet } from "@/infrastructure/testing/mongo";
import { metrics } from "@/lib/metrics";
import { withApi } from "@/lib/with-api";
import { GET, POST } from "./route";

const ask = () => GET(new Request("http://localhost/api/v1/metrics"));

beforeEach(() => {
  metrics.requests.reset();
  metrics.duration.reset();
});

describe("GET /api/v1/metrics", () => {
  it("responde en formato Prometheus sin exigir token", async () => {
    const res = await ask();

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/plain");
    expect(await res.text()).toContain("# TYPE http_requests_total counter");
  });

  it("incluye las peticiones por ruta, método y estado, y su duración", async () => {
    await withApi(() => Response.json({}), { public: true })(
      new Request("http://localhost/api/v1/things"),
    );

    const text = await (await ask()).text();
    expect(text).toContain(
      'http_requests_total{route="/api/v1/things",method="GET",status="200"} 1',
    );
    expect(text).toContain("http_request_duration_seconds_bucket");
  });

  it("incluye las métricas por defecto de Node", async () => {
    expect(await (await ask()).text()).toContain("process_cpu_user_seconds_total");
  });

  it("no cuenta sus propias consultas", async () => {
    await ask();
    await ask();

    const text = await (await ask()).text();
    expect(text).not.toContain('route="/api/v1/metrics"');
  });

  it("responde 405 problem+json a otros métodos", async () => {
    const res = await POST(new Request("http://localhost/api/v1/metrics", { method: "POST" }));

    expect(res.status).toBe(405);
    expect(res.headers.get("Content-Type")).toBe("application/problem+json");
  });
});

describe("GET /api/v1/metrics con los eventos", () => {
  const savedEnv = { ...process.env };
  let replSet: MongoMemoryReplSet;

  beforeAll(async () => {
    replSet = await startMongoReplSet();
    process.env.MONGODB_URI = replSet.getUri();
    process.env.MONGODB_DB = "test";
  }, 180_000);

  afterAll(async () => {
    await closeMongo();
    await replSet?.stop();
    process.env = savedEnv;
  });

  it("publica los eventos pendientes, contados al consultar", async () => {
    expect(await (await ask()).text()).toContain("\nevents_pending 0");
    for (let i = 0; i < 3; i++) {
      await withTransaction((session) => recordEvent(session, { type: "thing.created", data: {} }));
    }
    await (
      await getDb()
    )
      .collection(OUTBOX_COLLECTION)
      .updateOne({}, { $set: { publishedAt: new Date() } });

    expect(await (await ask()).text()).toContain("\nevents_pending 2");
  });

  it("publica desde el principio los resultados de publicar y consumir", async () => {
    const text = await (await ask()).text();

    for (const result of ["ok", "failed"]) {
      expect(text).toContain(`events_published_total{result="${result}"}`);
    }
    for (const result of ["processed", "repeated", "failed", "dead_letter"]) {
      expect(text).toContain(`events_consumed_total{result="${result}"}`);
    }
  });

  it("si MongoDB no responde contesta igual, sin el número de pendientes", async () => {
    await ask();
    await closeMongo();
    process.env.MONGODB_URI = "mongodb://127.0.0.1:1";
    process.env.MONGODB_TIMEOUT_MS = "500";

    const res = await ask();

    expect(res.status).toBe(200);
    expect(await res.text()).not.toMatch(/^events_pending /m);
  });
});
