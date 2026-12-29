import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundError, UnauthenticatedError } from "./errors";
import { metrics } from "./metrics";
import { isWithApi, withApi } from "./with-api";

const fakeLog = vi.hoisted(() => ({
  error: vi.fn(),
  debug: vi.fn(),
  child: vi.fn(),
}));
const childLogger = vi.hoisted(() => vi.fn());
const verifyAccessToken = vi.hoisted(() => vi.fn());

vi.mock("./logger", () => ({ logger: { child: childLogger } }));
vi.mock("./jwt", () => ({ verifyAccessToken }));

const url = "http://localhost/api/v1/things/42";
const user = { userId: "user-1", orgId: "org-1", role: "ADMIN" as const };
const withToken = { Authorization: "Bearer good.token.here" };
const publicRoute = { public: true } as const;

beforeEach(() => {
  fakeLog.error.mockReset();
  fakeLog.debug.mockReset();
  fakeLog.child.mockReset().mockReturnValue(fakeLog);
  childLogger.mockReset().mockReturnValue(fakeLog);
  verifyAccessToken.mockReset().mockResolvedValue(user);
});

describe("withApi (correlación y errores)", () => {
  it("devuelve el identificador de correlación recibido en la respuesta", async () => {
    const GET = withApi(() => Response.json({ ok: true }), publicRoute);
    const res = await GET(new Request(url, { headers: { "X-Correlation-Id": "abc-1" } }));

    expect(res.status).toBe(200);
    expect(res.headers.get("X-Correlation-Id")).toBe("abc-1");
  });

  it("genera un identificador si la petición no lo trae", async () => {
    const GET = withApi(() => Response.json({ ok: true }), publicRoute);
    const res = await GET(new Request(url));

    expect(res.headers.get("X-Correlation-Id")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("convierte un error de aplicación en problem+json con el id y la ruta", async () => {
    const GET = withApi(() => {
      throw new NotFoundError();
    }, publicRoute);
    const res = await GET(new Request(url, { headers: { "X-Correlation-Id": "abc-1" } }));
    const body = await res.json();

    expect(res.status).toBe(404);
    expect(res.headers.get("Content-Type")).toBe("application/problem+json");
    expect(res.headers.get("X-Correlation-Id")).toBe("abc-1");
    expect(body).toMatchObject({
      status: 404,
      instance: "/api/v1/things/42",
      correlationId: "abc-1",
    });
    expect(fakeLog.error).not.toHaveBeenCalled();
  });

  it("convierte un error inesperado en 500 genérico y lo registra en el log", async () => {
    const GET = withApi(async () => {
      throw new Error("db password=secret");
    }, publicRoute);
    const res = await GET(new Request(url, { headers: { "X-Correlation-Id": "abc-1" } }));
    const text = await res.text();

    expect(res.status).toBe(500);
    expect(text).not.toContain("secret");
    expect(res.headers.get("X-Correlation-Id")).toBe("abc-1");
    expect(fakeLog.error).toHaveBeenCalledTimes(1);
    expect(fakeLog.error.mock.calls[0][0]).toMatchObject({
      err: expect.any(Error),
      method: "GET",
      path: "/api/v1/things/42",
    });
  });

  it("marca el handler para que el test guardián lo reconozca", () => {
    expect(isWithApi(withApi(() => Response.json({}), publicRoute))).toBe(true);
    expect(isWithApi(withApi(() => Response.json({})))).toBe(true);
    expect(isWithApi(() => Response.json({}))).toBe(false);
    expect(isWithApi(undefined)).toBe(false);
  });
});

describe("withApi (ruta pública)", () => {
  it("no exige token ni autentica, y su contexto no tiene usuario", async () => {
    const seen = vi.fn();
    const GET = withApi((_req, ctx) => {
      seen(ctx);
      return Response.json({});
    }, publicRoute);

    const res = await GET(new Request(url, { headers: { "X-Correlation-Id": "abc-1" } }), {
      params: Promise.resolve({ id: "42" }),
    });

    expect(res.status).toBe(200);
    expect(verifyAccessToken).not.toHaveBeenCalled();
    expect(seen).toHaveBeenCalledWith({
      correlationId: "abc-1",
      params: { id: "42" },
      log: fakeLog,
    });
    expect(seen.mock.calls[0][0]).not.toHaveProperty("user");
    expect(childLogger).toHaveBeenCalledWith({ correlationId: "abc-1" });
  });
});

describe("withApi (ruta protegida)", () => {
  it("con token válido pasa al handler el usuario y añade userId y orgId al log", async () => {
    const seen = vi.fn();
    const GET = withApi((_req, ctx) => {
      seen(ctx);
      return Response.json({});
    });

    const res = await GET(
      new Request(url, { headers: { ...withToken, "X-Correlation-Id": "abc-1" } }),
    );

    expect(res.status).toBe(200);
    expect(verifyAccessToken).toHaveBeenCalledWith("good.token.here");
    expect(seen).toHaveBeenCalledWith({ correlationId: "abc-1", params: {}, log: fakeLog, user });
    expect(fakeLog.child).toHaveBeenCalledWith({ userId: "user-1", orgId: "org-1" });
  });

  it("sin token responde 401 con WWW-Authenticate y no ejecuta el handler", async () => {
    const handler = vi.fn(() => Response.json({}));
    const GET = withApi(handler);

    const res = await GET(new Request(url, { headers: { "X-Correlation-Id": "abc-1" } }));
    const body = await res.json();

    expect(res.status).toBe(401);
    expect(res.headers.get("Content-Type")).toBe("application/problem+json");
    expect(res.headers.get("WWW-Authenticate")).toBe("Bearer");
    expect(res.headers.get("X-Correlation-Id")).toBe("abc-1");
    expect(body).toMatchObject({ status: 401, correlationId: "abc-1" });
    expect(handler).not.toHaveBeenCalled();
  });

  it("con token inválido responde 401 genérico y registra el motivo real en debug", async () => {
    const cause = new Error("signature verification failed");
    verifyAccessToken.mockRejectedValue(
      new UnauthenticatedError("Invalid or expired token.", cause),
    );
    const GET = withApi(() => Response.json({}));

    const res = await GET(new Request(url, { headers: withToken }));
    const text = await res.text();

    expect(res.status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toBe("Bearer");
    expect(text).not.toContain("signature");
    expect(fakeLog.debug).toHaveBeenCalledWith({ err: cause }, "Authentication failed");
    expect(fakeLog.error).not.toHaveBeenCalled();
  });

  it("si falla la configuración del servicio responde 500, no 401", async () => {
    verifyAccessToken.mockRejectedValue(new Error("Missing required environment variable"));
    const GET = withApi(() => Response.json({}));

    const res = await GET(new Request(url, { headers: withToken }));

    expect(res.status).toBe(500);
    expect(fakeLog.error).toHaveBeenCalledTimes(1);
  });
});

async function requestSeries() {
  return (await metrics.requests.get()).values;
}

describe("withApi (métricas)", () => {
  beforeEach(() => {
    metrics.requests.reset();
    metrics.duration.reset();
  });

  it("cuenta la petición con la ruta como patrón, el método y el estado", async () => {
    const GET = withApi(() => Response.json({}), publicRoute);
    const params = (id: string) => ({ params: Promise.resolve({ id }) });

    await GET(new Request("http://localhost/api/v1/projects/42"), params("42"));
    await GET(new Request("http://localhost/api/v1/projects/43"), params("43"));

    expect(await requestSeries()).toEqual([
      {
        labels: { route: "/api/v1/projects/{id}", method: "GET", status: "200" },
        value: 2,
      },
    ]);
  });

  it("registra la duración de la petición", async () => {
    const GET = withApi(() => Response.json({}), publicRoute);
    await GET(new Request(url));

    const { values } = await metrics.duration.get();
    const count = values.find((v) => v.metricName === "http_request_duration_seconds_count");
    expect(count?.value).toBe(1);
    expect(count?.labels).toMatchObject({ method: "GET", status: "200" });
  });

  it("cuenta también las respuestas de error con su estado", async () => {
    const unauthenticated = withApi(() => Response.json({}));
    const failing = withApi(async () => {
      throw new Error("boom");
    }, publicRoute);

    await unauthenticated(new Request(url));
    await failing(new Request(url));

    const statuses = (await requestSeries()).map((s) => s.labels.status).sort();
    expect(statuses).toEqual(["401", "500"]);
  });

  it("usa la etiqueta de ruta indicada en las opciones", async () => {
    const GET = withApi(() => Response.json({}), { public: true, route: "unmatched" });
    await GET(new Request("http://localhost/api/v1/cualquier/cosa"));

    expect((await requestSeries())[0].labels.route).toBe("unmatched");
  });

  it("no mide la ruta si se indica metrics: false", async () => {
    const GET = withApi(() => Response.json({}), { public: true, metrics: false });
    await GET(new Request(url));

    expect(await requestSeries()).toEqual([]);
  });

  it("mide una ruta sin parámetros aunque Next.js entregue params como undefined", async () => {
    const GET = withApi(() => Response.json({}), publicRoute);
    const routeContext = { params: Promise.resolve(undefined) } as unknown as {
      params: Promise<Record<string, string>>;
    };

    const res = await GET(new Request("http://localhost/api/v1/things"), routeContext);

    expect(res.status).toBe(200);
    expect(await requestSeries()).toEqual([
      { labels: { route: "/api/v1/things", method: "GET", status: "200" }, value: 1 },
    ]);
  });

  it("un fallo al medir no rompe la petición y se registra en el log", async () => {
    const failure = new Error("registry broken");
    const spy = vi.spyOn(metrics.requests, "inc").mockImplementation(() => {
      throw failure;
    });
    const GET = withApi(() => Response.json({ ok: true }), publicRoute);

    const res = await GET(new Request(url));
    spy.mockRestore();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(fakeLog.error).toHaveBeenCalledWith(
      { err: failure },
      "Failed to record request metrics",
    );
  });
});

describe("withApi (permisos)", () => {
  const asRole = (role: string) => verifyAccessToken.mockResolvedValue({ ...user, role });

  it("ejecuta el handler si el rol tiene el permiso", async () => {
    const GET = withApi(() => Response.json({ ok: true }), { permission: "audit:read" });

    const res = await GET(new Request(url, { headers: withToken }));

    expect(res.status).toBe(200);
  });

  it("403 problem+json genérico sin ejecutar el handler, y el motivo solo en el log", async () => {
    asRole("VIEWER");
    const handler = vi.fn(() => Response.json({}));
    const GET = withApi(handler, { permission: "audit:read" });

    const res = await GET(new Request(url, { headers: withToken }));
    const text = await res.text();

    expect(res.status).toBe(403);
    expect(res.headers.get("Content-Type")).toBe("application/problem+json");
    expect(JSON.parse(text)).toMatchObject({
      status: 403,
      title: "Forbidden",
      detail: "You do not have permission to perform this action.",
    });
    expect(text).not.toContain("audit:read");
    expect(handler).not.toHaveBeenCalled();
    expect(fakeLog.debug).toHaveBeenCalledWith(
      { permission: "audit:read", role: "VIEWER" },
      "Permission denied",
    );
    expect(fakeLog.error).not.toHaveBeenCalled();
  });

  it("sin permiso declarado vale cualquier rol", async () => {
    asRole("VIEWER");
    const GET = withApi(() => Response.json({ ok: true }));

    const res = await GET(new Request(url, { headers: withToken }));

    expect(res.status).toBe(200);
  });

  it("sin token responde 401, no 403", async () => {
    const GET = withApi(() => Response.json({}), { permission: "audit:read" });

    const res = await GET(new Request(url));

    expect(res.status).toBe(401);
  });
});
