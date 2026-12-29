import { beforeEach, describe, expect, it, vi } from "vitest";
import { routeHandlers } from "./route-handlers";

const verifyAccessToken = vi.hoisted(() => vi.fn());
vi.mock("./jwt", () => ({ verifyAccessToken }));

const url = "http://localhost/api/v1/things";
const corr = { "X-Correlation-Id": "abc-1" };
const withToken = { Authorization: "Bearer good.token.here" };

const implemented = {
  GET: () => Response.json({ items: [] }),
  POST: () => Response.json({ created: true }, { status: 201 }),
};
const protectedRoute = routeHandlers(implemented);
const publicRoute = routeHandlers(implemented, { public: true });

beforeEach(() => {
  verifyAccessToken
    .mockReset()
    .mockResolvedValue({ userId: "u", orgId: "o", role: "OWNER" as const });
});

describe("routeHandlers (ruta pública)", () => {
  it("ejecuta los métodos que la ruta implementa", async () => {
    const get = await publicRoute.GET(new Request(url));
    const post = await publicRoute.POST(new Request(url, { method: "POST" }));

    expect(get.status).toBe(200);
    expect(post.status).toBe(201);
  });

  it("responde 405 problem+json con Allow a un método no implementado", async () => {
    const res = await publicRoute.DELETE(new Request(url, { method: "DELETE", headers: corr }));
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
    const res = await publicRoute.OPTIONS(new Request(url, { method: "OPTIONS" }));

    expect(res.status).toBe(204);
    expect(res.headers.get("Allow")).toBe("GET, POST, HEAD, OPTIONS");
  });

  it("no anuncia HEAD si la ruta no implementa GET", async () => {
    const onlyPost = routeHandlers({ POST: () => Response.json({}) }, { public: true });
    const res = await onlyPost.OPTIONS(new Request(url, { method: "OPTIONS" }));

    expect(res.headers.get("Allow")).toBe("POST, OPTIONS");
  });
});

describe("routeHandlers (ruta protegida)", () => {
  it("exige token en los métodos implementados", async () => {
    const without = await protectedRoute.GET(new Request(url));
    const withAuth = await protectedRoute.GET(new Request(url, { headers: withToken }));

    expect(without.status).toBe(401);
    expect(withAuth.status).toBe(200);
  });

  it("exige token también para responder 405, y con token devuelve el 405", async () => {
    const without = await protectedRoute.DELETE(new Request(url, { method: "DELETE" }));
    const withAuth = await protectedRoute.DELETE(
      new Request(url, { method: "DELETE", headers: withToken }),
    );

    expect(without.status).toBe(401);
    expect(withAuth.status).toBe(405);
  });

  it("OPTIONS es público aunque la ruta sea protegida", async () => {
    const res = await protectedRoute.OPTIONS(new Request(url, { method: "OPTIONS" }));

    expect(res.status).toBe(204);
    expect(res.headers.get("Allow")).toBe("GET, POST, HEAD, OPTIONS");
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });
});

describe("routeHandlers (permisos por método)", () => {
  const route = routeHandlers(implemented, {
    permissions: { POST: "audit:read", DELETE: "audit:read" },
  });
  const ask = (method: "GET" | "POST" | "DELETE") =>
    route[method](new Request(url, { method, headers: withToken }));

  beforeEach(() => {
    verifyAccessToken.mockResolvedValue({ userId: "u", orgId: "o", role: "VIEWER" });
  });

  it("aplica el permiso solo al método que lo declara", async () => {
    expect((await ask("GET")).status).toBe(200);
    expect((await ask("POST")).status).toBe(403);
  });

  it("un método no implementado responde 405 aunque se le declare un permiso", async () => {
    expect((await ask("DELETE")).status).toBe(405);
  });
});
