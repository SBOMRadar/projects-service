import { beforeEach, describe, expect, it } from "vitest";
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
