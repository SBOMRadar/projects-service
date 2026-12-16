import { describe, expect, it } from "vitest";
import { routeHandlers } from "./route-handlers";

const url = "http://localhost/api/v1/things";
const corr = { "X-Correlation-Id": "abc-1" };

const handlers = routeHandlers({
  GET: () => Response.json({ items: [] }),
  POST: () => Response.json({ created: true }, { status: 201 }),
});

describe("routeHandlers", () => {
  it("ejecuta los métodos que la ruta implementa", async () => {
    const get = await handlers.GET(new Request(url));
    const post = await handlers.POST(new Request(url, { method: "POST" }));

    expect(get.status).toBe(200);
    expect(post.status).toBe(201);
  });

  it("responde 405 problem+json con Allow a un método no implementado", async () => {
    const res = await handlers.DELETE(new Request(url, { method: "DELETE", headers: corr }));
    const body = await res.json();

    expect(res.status).toBe(405);
    expect(res.headers.get("Content-Type")).toBe("application/problem+json");
    expect(res.headers.get("Allow")).toBe("GET, POST, HEAD, OPTIONS");
    expect(res.headers.get("X-Correlation-Id")).toBe("abc-1");
    expect(body).toMatchObject({
      status: 405,
      title: "Method Not Allowed",
      instance: "/api/v1/things",
      correlationId: "abc-1",
    });
  });

  it("OPTIONS responde 204 con los métodos realmente soportados", async () => {
    const res = await handlers.OPTIONS(new Request(url, { method: "OPTIONS" }));

    expect(res.status).toBe(204);
    expect(res.headers.get("Allow")).toBe("GET, POST, HEAD, OPTIONS");
  });

  it("no anuncia HEAD si la ruta no implementa GET", async () => {
    const onlyPost = routeHandlers({ POST: () => Response.json({}) });
    const res = await onlyPost.OPTIONS(new Request(url, { method: "OPTIONS" }));

    expect(res.headers.get("Allow")).toBe("POST, OPTIONS");
  });
});
