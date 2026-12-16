import { describe, expect, it } from "vitest";
import { DELETE, GET, OPTIONS, PATCH, POST, PUT } from "./route";

describe("ruta comodín de /api/v1", () => {
  it.each([
    ["GET", GET],
    ["POST", POST],
    ["PUT", PUT],
    ["PATCH", PATCH],
    ["DELETE", DELETE],
    ["OPTIONS", OPTIONS],
  ])("%s a una ruta desconocida devuelve 404 problem+json", async (method, handler) => {
    const res = await handler(
      new Request("http://localhost/api/v1/does/not/exist", {
        method,
        headers: { "X-Correlation-Id": "abc-1" },
      }),
    );
    const body = await res.json();

    expect(res.status).toBe(404);
    expect(res.headers.get("Content-Type")).toBe("application/problem+json");
    expect(res.headers.get("X-Correlation-Id")).toBe("abc-1");
    expect(body).toMatchObject({
      status: 404,
      instance: "/api/v1/does/not/exist",
      correlationId: "abc-1",
    });
  });
});
