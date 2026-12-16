import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("GET /api/v1/health", () => {
  it("responde 200 con status ok y el identificador de correlación", async () => {
    const res = await GET(new Request("http://localhost/api/v1/health"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
    expect(res.headers.get("X-Correlation-Id")).toBeTruthy();
  });
});
