import { afterEach, describe, expect, it } from "vitest";
import { metrics } from "@/lib/metrics";
import { GET, POST } from "./route";

const savedEnv = { ...process.env };
const ask = () => GET(new Request("http://localhost/api/v1/health/live"));

afterEach(() => {
  process.env = { ...savedEnv };
});

describe("GET /api/v1/health/live", () => {
  it("responde 200 con status ok y el identificador de correlación, sin exigir token", async () => {
    const res = await ask();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
    expect(res.headers.get("X-Correlation-Id")).toBeTruthy();
  });

  it("responde 200 aunque MongoDB no esté configurado ni disponible", async () => {
    delete process.env.MONGODB_URI;
    delete process.env.MONGODB_DB;

    expect((await ask()).status).toBe(200);
  });

  it("no se cuenta en las métricas de uso", async () => {
    metrics.requests.reset();
    await ask();

    expect((await metrics.requests.get()).values).toEqual([]);
  });

  it("responde 405 problem+json a otros métodos", async () => {
    const res = await POST(new Request("http://localhost/api/v1/health/live", { method: "POST" }));

    expect(res.status).toBe(405);
    expect(res.headers.get("Content-Type")).toBe("application/problem+json");
  });
});
