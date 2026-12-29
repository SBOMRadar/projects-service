import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BadGatewayError, GatewayTimeoutError, UpstreamUnavailableError } from "@/lib/errors";
import { resetCircuits } from "./circuit-breaker";
import { createHttpClient, type HttpClientOptions, type HttpRequestInit } from "./client";
import { withRetries } from "./retry";

const URL = "http://github.test/repos";
const fetchMock = vi.fn<typeof fetch>();

const ok = () => new Response("ok");
const serverError = () => new Response(null, { status: 500 });

/** Lanza la llamada y adelanta el reloj hasta que terminan todas las esperas. */
async function call(init?: HttpRequestInit, options?: HttpClientOptions) {
  const client = createHttpClient("github", options);
  const result = client.fetch(URL, init).catch((error: unknown) => error);
  await vi.runAllTimersAsync();
  return result;
}

beforeEach(() => {
  resetCircuits();
  vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
  vi.spyOn(Math, "random").mockReturnValue(1);
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("retries", () => {
  it.each(["GET", "HEAD", "get"])("hides a one-off failure of a %s", async (method) => {
    fetchMock.mockResolvedValueOnce(serverError()).mockImplementation(async () => ok());

    const response = (await call({ method })) as Response;

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gives up after the two retries", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));

    expect(await call()).toBeInstanceOf(BadGatewayError);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("uses the number of retries of the service", async () => {
    fetchMock.mockImplementation(async () => serverError());

    await call(undefined, { retries: 1 });

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])("makes a single attempt for a %s", async (method) => {
    fetchMock.mockImplementation(async () => serverError());

    expect(await call({ method })).toBeInstanceOf(BadGatewayError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries a write declared safe", async () => {
    fetchMock.mockResolvedValueOnce(serverError()).mockImplementation(async () => ok());

    const response = (await call({ method: "POST", safeToRetry: true })) as Response;

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([404, 429])("does not retry a %i", async (status) => {
    fetchMock.mockImplementation(async () => new Response(null, { status }));

    await call();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries after a timeout", async () => {
    const operation = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new GatewayTimeoutError("github"))
      .mockResolvedValue("ok");

    const result = withRetries(operation, { retries: 2, maxRetryAfterMs: 0 });
    await vi.runAllTimersAsync();

    expect(await result).toBe("ok");
  });

  it.each([
    [1, 500, 1000],
    [0, 250, 500],
  ])("waits longer each time (random %i)", async (random, first, second) => {
    vi.mocked(Math.random).mockReturnValue(random);
    fetchMock.mockImplementation(async () => serverError());
    const result = createHttpClient("github")
      .fetch(URL)
      .catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(first - 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(second - 1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    expect(await result).toBeInstanceOf(BadGatewayError);
  });

  it("makes no more attempts once the caller cancels", async () => {
    fetchMock.mockImplementation(async () => serverError());
    const controller = new AbortController();
    const reason = new Error("caller gave up");
    const result = createHttpClient("github")
      .fetch(URL, { signal: controller.signal })
      .catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(100);
    controller.abort(reason);
    await vi.runAllTimersAsync();

    expect(await result).toBe(reason);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("rate limit", () => {
  const limited = (retryAfter?: string) => async () =>
    new Response(null, {
      status: 429,
      headers: retryAfter === undefined ? {} : { "Retry-After": retryAfter },
    });

  /** Lanza un `GET` y devuelve su resultado sin mover el reloj. */
  const start = (options?: HttpClientOptions) =>
    createHttpClient("github", options)
      .fetch(URL)
      .catch((error: unknown) => error);

  it.each([
    ["seconds", () => "3"],
    ["an HTTP date", () => new Date(Date.now() + 3000).toUTCString()],
  ])("waits what Retry-After asks in %s", async (_format, header) => {
    vi.setSystemTime(new Date("2027-01-01T00:00:00Z"));
    fetchMock.mockImplementationOnce(limited(header())).mockImplementation(async () => ok());
    const result = start();

    await vi.advanceTimersByTimeAsync(2999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(((await result) as Response).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("stops after the retries and forwards Retry-After", async () => {
    fetchMock.mockImplementation(limited("1"));
    const result = start();
    await vi.runAllTimersAsync();

    expect(await result).toMatchObject({ status: 503, headers: { "Retry-After": "1" } });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("fails at once when the wait is over the limit", async () => {
    fetchMock.mockImplementation(limited("11"));

    expect(await start()).toMatchObject({ status: 503, headers: { "Retry-After": "11" } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("accepts a longer wait when the service allows it", async () => {
    fetchMock.mockImplementationOnce(limited("60")).mockImplementation(async () => ok());
    const result = start({ maxRetryAfterMs: 60_000 });
    await vi.runAllTimersAsync();

    expect(((await result) as Response).status).toBe(200);
  });

  it.each([undefined, "soon", "-5", "1.5"])("does not retry with Retry-After %s", async (value) => {
    fetchMock.mockImplementation(limited(value));

    const error = await start();

    expect(error).toBeInstanceOf(UpstreamUnavailableError);
    expect((error as UpstreamUnavailableError).headers).toEqual({});
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not repeat a write, but forwards Retry-After", async () => {
    fetchMock.mockImplementation(limited("3"));

    const result = await call({ method: "POST" });

    expect(result).toMatchObject({ status: 503, headers: { "Retry-After": "3" } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
