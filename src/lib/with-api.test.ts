import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotFoundError } from "./errors";
import { isWithApi, withApi } from "./with-api";

const { fakeLog } = vi.hoisted(() => ({ fakeLog: { error: vi.fn() } }));
const childLogger = vi.hoisted(() => vi.fn());

vi.mock("./logger", () => ({ logger: { child: childLogger } }));

const url = "http://localhost/api/v1/things/42";

beforeEach(() => {
  fakeLog.error.mockClear();
  childLogger.mockReset().mockReturnValue(fakeLog);
});

describe("withApi", () => {
  it("devuelve el identificador de correlación recibido en la respuesta", async () => {
    const GET = withApi(() => Response.json({ ok: true }));
    const res = await GET(new Request(url, { headers: { "X-Correlation-Id": "abc-1" } }));

    expect(res.status).toBe(200);
    expect(res.headers.get("X-Correlation-Id")).toBe("abc-1");
  });

  it("genera un identificador si la petición no lo trae", async () => {
    const GET = withApi(() => Response.json({ ok: true }));
    const res = await GET(new Request(url));

    expect(res.headers.get("X-Correlation-Id")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("pasa al handler el identificador, los parámetros de ruta y un logger con el id", async () => {
    const seen = vi.fn();
    const GET = withApi((_req, ctx) => {
      seen(ctx);
      return Response.json({});
    });

    await GET(new Request(url, { headers: { "X-Correlation-Id": "abc-1" } }), {
      params: Promise.resolve({ id: "42" }),
    });

    expect(seen).toHaveBeenCalledWith({
      correlationId: "abc-1",
      params: { id: "42" },
      log: fakeLog,
    });
    expect(childLogger).toHaveBeenCalledWith({ correlationId: "abc-1" });
  });

  it("convierte un error de aplicación en problem+json con el id y la ruta", async () => {
    const GET = withApi(() => {
      throw new NotFoundError();
    });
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
    });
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
    expect(isWithApi(withApi(() => Response.json({})))).toBe(true);
    expect(isWithApi(() => Response.json({}))).toBe(false);
    expect(isWithApi(undefined)).toBe(false);
  });
});
