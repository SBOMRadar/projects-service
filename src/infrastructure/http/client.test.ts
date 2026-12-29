import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BadGatewayError, GatewayTimeoutError, UpstreamUnavailableError } from "@/lib/errors";
import { toProblemResponse } from "@/lib/problem";
import { resetCircuits } from "./circuit-breaker";
import { createHttpClient } from "./client";

const URL = "http://github.test/repos?access_token=secret-token";
const fetchMock = vi.fn<typeof fetch>();
const client = createHttpClient("github", { timeoutMs: 20, retries: 0 });

/** No responde nunca; como `fetch`, falla cuando se aborta la señal. */
function hang(_url: unknown, init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
  });
}

/** Responde con las cabeceras, pero el cuerpo no termina de llegar. */
async function hangBody(_url: unknown, init?: RequestInit): Promise<Response> {
  const body = new ReadableStream({
    start(controller) {
      init?.signal?.addEventListener("abort", () => controller.error(init.signal?.reason));
    },
  });
  return new Response(body);
}

const call = (init?: RequestInit) => client.fetch(URL, init).catch((error: unknown) => error);

beforeEach(() => {
  resetCircuits();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("createHttpClient", () => {
  it("returns the response with its status, headers and body", async () => {
    fetchMock.mockResolvedValue(Response.json({ id: 1 }, { headers: { ETag: "abc" } }));

    const response = await client.fetch(URL);

    expect(response.status).toBe(200);
    expect(response.headers.get("ETag")).toBe("abc");
    expect(await response.json()).toEqual({ id: 1 });
  });

  it("returns responses without a body", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    expect((await client.fetch(URL)).status).toBe(204);
  });

  it.each([401, 404, 422])("returns a %i for the caller to interpret", async (status) => {
    fetchMock.mockResolvedValue(new Response("nope", { status }));

    const response = await client.fetch(URL);

    expect(response.status).toBe(status);
    expect(await response.text()).toBe("nope");
  });

  it.each([500, 503])("fails with 502 when the service answers %i", async (status) => {
    fetchMock.mockResolvedValue(new Response("boom", { status }));

    expect(await call()).toBeInstanceOf(BadGatewayError);
  });

  it("fails with 502 when it cannot connect", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));

    expect(await call()).toBeInstanceOf(BadGatewayError);
  });

  it("fails with 503 when the service answers 429", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 429 }));

    expect(await call()).toBeInstanceOf(UpstreamUnavailableError);
  });

  it("fails with 504 when there is no response in time", async () => {
    fetchMock.mockImplementation(hang);

    expect(await call()).toBeInstanceOf(GatewayTimeoutError);
  });

  it("fails with 504 when the body does not arrive in time", async () => {
    fetchMock.mockImplementation(hangBody);

    expect(await call()).toBeInstanceOf(GatewayTimeoutError);
  });

  it("does not report a cancellation by the caller as a failure of the service", async () => {
    fetchMock.mockImplementation(hang);
    const controller = new AbortController();
    const reason = new Error("caller gave up");

    const result = call({ signal: controller.signal });
    controller.abort(reason);

    expect(await result).toBe(reason);
  });

  it("does not reveal the URL, the credentials or the external body", async () => {
    fetchMock.mockResolvedValue(new Response("internal stack trace", { status: 500 }));

    const error = await call({ headers: { Authorization: "Bearer other-secret" } });
    const problem = toProblemResponse(error, { correlationId: "c-1", instance: "/api/v1/x" });
    const body = await problem.text();

    expect(problem.status).toBe(502);
    expect(body).toContain("The github service failed to respond.");
    expect(body).not.toMatch(/github\.test|secret|stack trace/);
  });
});
