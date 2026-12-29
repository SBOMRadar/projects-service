import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BadGatewayError, CircuitOpenError } from "@/lib/errors";
import { resetCircuits } from "./circuit-breaker";
import { createHttpClient, type HttpClient } from "./client";

const URL = "http://github.test/repos";
const SECOND = 1000;
const fetchMock = vi.fn<typeof fetch>();

const github = createHttpClient("github", { retries: 0 });

/** Hace una llamada en la que el servicio responde con `status`. */
function call(status: number, client: HttpClient = github) {
  fetchMock.mockImplementationOnce(async () => new Response(null, { status }));
  return client.fetch(URL).catch((error: unknown) => error);
}

async function repeat(times: number, status: number, client?: HttpClient) {
  for (let i = 0; i < times; i++) await call(status, client);
}

/** `true` si la llamada falla sin llegar a contactar con el servicio. */
async function isOpen(client: HttpClient = github) {
  const before = fetchMock.mock.calls.length;
  const result = await call(200, client);
  const contacted = fetchMock.mock.calls.length > before;
  fetchMock.mockReset(); // Descarta la respuesta preparada si no se ha usado.
  return result instanceof CircuitOpenError && !contacted;
}

const open = () => repeat(5, 500);
const later = (ms: number) => vi.advanceTimersByTime(ms);

beforeEach(() => {
  resetCircuits();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("circuit breaker", () => {
  it("opens when more than half of at least five attempts fail", async () => {
    await repeat(2, 200);
    await repeat(3, 500);

    const before = fetchMock.mock.calls.length;
    expect(await call(200)).toBeInstanceOf(CircuitOpenError);
    expect(fetchMock).toHaveBeenCalledTimes(before);
  });

  it("stays closed with exactly half of failures", async () => {
    await repeat(3, 200);
    await repeat(3, 500);

    expect(await isOpen()).toBe(false);
  });

  it("stays closed with only four attempts", async () => {
    await repeat(4, 500);

    expect(await isOpen()).toBe(false);
  });

  it("forgets the attempts older than the window", async () => {
    await repeat(4, 500);
    later(60 * SECOND);
    await call(500);

    expect(await isOpen()).toBe(false);
  });

  it("says how long is left in Retry-After", async () => {
    await open();
    later(12 * SECOND);

    expect(await call(200)).toMatchObject({ status: 503, headers: { "Retry-After": "18" } });
  });

  it("closes, starting from zero, when the probe succeeds", async () => {
    await open();
    later(30 * SECOND);

    expect(((await call(200)) as Response).status).toBe(200);
    await repeat(4, 500);
    expect(await isOpen()).toBe(false);
  });

  it("opens again when the probe fails", async () => {
    await open();
    later(30 * SECOND);

    expect(await call(500)).toBeInstanceOf(BadGatewayError);
    later(29 * SECOND);
    expect(await isOpen()).toBe(true);
  });

  it("lets a single probe through at a time", async () => {
    await open();
    later(30 * SECOND);
    let answer!: (response: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const probe = github.fetch(URL);

    expect(await isOpen()).toBe(true);
    answer(new Response("ok"));
    expect((await probe).status).toBe(200);
    expect(await isOpen()).toBe(false);
  });

  it("allows another probe when the caller cancels it", async () => {
    await open();
    later(30 * SECOND);
    const reason = new Error("caller gave up");
    fetchMock.mockRejectedValueOnce(reason);

    await expect(github.fetch(URL, { signal: AbortSignal.abort(reason) })).rejects.toBe(reason);
    expect(await isOpen()).toBe(false);
  });

  it.each([401, 404, 429])("does not count a %i as a failure", async (status) => {
    await repeat(20, status);

    expect(await isOpen()).toBe(false);
  });

  it("does not affect other services", async () => {
    await open();

    expect(await isOpen(createHttpClient("identity"))).toBe(false);
  });

  it("is shared by the clients of a service", async () => {
    await open();

    expect(await isOpen(createHttpClient("github"))).toBe(true);
  });

  it("uses the thresholds of the service", async () => {
    const client = createHttpClient("gitlab", { retries: 0, circuit: { minimumAttempts: 2 } });
    await repeat(2, 500, client);

    expect(await isOpen(client)).toBe(true);
  });

  it("stops retrying once the circuit opens", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout"] });
    fetchMock.mockImplementation(async () => new Response(null, { status: 500 }));
    const client = createHttpClient("github", { maxRetryAfterMs: 60 * SECOND });
    const run = async () => {
      const result = client.fetch(URL).catch((error: unknown) => error);
      await vi.runAllTimersAsync();
      return result;
    };

    expect(await run()).toBeInstanceOf(BadGatewayError);
    expect(await run()).toBeInstanceOf(CircuitOpenError);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });
});
