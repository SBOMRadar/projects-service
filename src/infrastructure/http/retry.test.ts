import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BadGatewayError, GatewayTimeoutError } from "@/lib/errors";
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
  vi.useFakeTimers({ toFake: ["setTimeout"] });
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

    const result = withRetries(operation, { retries: 2 });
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
