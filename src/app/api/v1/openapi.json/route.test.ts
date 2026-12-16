import { describe, expect, it } from "vitest";
import { GET, POST } from "./route";

describe("GET /api/v1/openapi.json", () => {
  it("devuelve el documento OpenAPI sin exigir token", async () => {
    const res = await GET(new Request("http://localhost/api/v1/openapi.json"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("application/json");
    expect(body.openapi).toBe("3.1.0");
    expect(body.paths["/api/v1/health/live"]).toBeDefined();
  });

  it("responde 405 problem+json a otros métodos", async () => {
    const res = await POST(new Request("http://localhost/api/v1/openapi.json", { method: "POST" }));

    expect(res.status).toBe(405);
    expect(res.headers.get("Content-Type")).toBe("application/problem+json");
  });
});
