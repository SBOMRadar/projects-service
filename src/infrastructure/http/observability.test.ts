import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getMetrics } from "@/app/api/v1/metrics/route";
import { logger } from "@/lib/logger";
import { metrics } from "@/lib/metrics";
import { withApi } from "@/lib/with-api";
import { resetCircuits } from "./circuit-breaker";
import { createHttpClient } from "./client";

const URL = "http://github.test/repos?access_token=secret-token";
const fetchMock = vi.fn<typeof fetch>();
const respond = (status: number) => async () => new Response(null, { status });

const levels = ["warn", "info", "debug"] as const;
let logs: Record<(typeof levels)[number], ReturnType<typeof spyOn>>;

const spyOn = (level: (typeof levels)[number]) => vi.spyOn(logger, level);

const exposed = async () =>
  (await getMetrics(new Request("http://localhost/api/v1/metrics"))).text();

/** Lanza la llamada y adelanta el reloj hasta que terminan las esperas. */
async function call(options = {}, init?: RequestInit) {
  const result = createHttpClient("github", options)
    .fetch(URL, init)
    .catch((error: unknown) => error);
  await vi.runAllTimersAsync();
  return result;
}

beforeEach(() => {
  resetCircuits();
  metrics.upstreamAttempts.reset();
  metrics.upstreamRetries.reset();
  metrics.upstreamCircuit.reset();
  vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
  vi.stubGlobal("fetch", fetchMock);
  logs = {
    warn: spyOn("warn"),
    info: spyOn("info"),
    debug: spyOn("debug"),
  };
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("upstream logs", () => {
  it("logs each failed attempt and each retry", async () => {
    fetchMock.mockImplementation(respond(500));

    await call();

    expect(logs.warn).toHaveBeenCalledTimes(3);
    expect(logs.warn).toHaveBeenCalledWith(
      expect.objectContaining({ service: "github", outcome: "error", reason: 500 }),
      "Upstream attempt failed",
    );
    expect(logs.debug).toHaveBeenCalledTimes(2);
  });

  it("includes the correlation id of the request", async () => {
    fetchMock.mockImplementation(respond(500));
    const handler = withApi(
      async () => {
        await createHttpClient("github", { retries: 0 }).fetch(URL);
        return new Response("ok");
      },
      { public: true, metrics: false },
    );

    await handler(
      new Request("http://localhost/api/v1/x", { headers: { "X-Correlation-Id": "c-42" } }),
    );

    expect(logs.warn).toHaveBeenCalledWith(
      expect.objectContaining({ correlationId: "c-42" }),
      "Upstream attempt failed",
    );
  });

  it("never logs the URL, the credentials or error messages", async () => {
    const network = Object.assign(new Error(`connect failed ${URL}`), { code: "ECONNREFUSED" });
    fetchMock.mockRejectedValue(new TypeError(`bad ${URL}`, { cause: network }));

    await call({}, { headers: { Authorization: "Bearer other-secret" } });

    const written = JSON.stringify(levels.flatMap((level) => logs[level].mock.calls));
    expect(written).toContain("ECONNREFUSED");
    expect(written).not.toMatch(/github\.test|secret/);
  });

  it("logs the changes of the circuit", async () => {
    fetchMock.mockImplementation(respond(500));
    const options = { retries: 0, circuit: { minimumAttempts: 1 } };

    await call(options);
    expect(logs.warn).toHaveBeenCalledWith(
      expect.objectContaining({ state: "open" }),
      "Upstream circuit changed",
    );

    vi.advanceTimersByTime(30_000);
    fetchMock.mockImplementation(respond(200));
    await call(options);
    expect(
      logs.info.mock.calls.map((args) => (args[0] as unknown as { state: string }).state),
    ).toEqual(["half-open", "closed"]);
  });
});

describe("upstream metrics", () => {
  it("counts attempts by outcome and retries", async () => {
    fetchMock
      .mockImplementationOnce(respond(500))
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockImplementation(respond(200));
    await call();
    fetchMock.mockImplementation(respond(429));
    await call();

    const text = await exposed();

    expect(text).toContain('upstream_attempts_total{service="github",outcome="error"} 2');
    expect(text).toContain('upstream_attempts_total{service="github",outcome="ok"} 1');
    expect(text).toContain('upstream_attempts_total{service="github",outcome="rate_limited"} 1');
    expect(text).toContain('upstream_retries_total{service="github"} 2');
  });

  it("shows the circuit closed and then open", async () => {
    createHttpClient("github");
    expect(await exposed()).toContain('upstream_circuit_state{service="github"} 0');

    fetchMock.mockImplementation(respond(500));
    await call({ retries: 0, circuit: { minimumAttempts: 1 } });

    expect(await exposed()).toContain('upstream_circuit_state{service="github"} 2');
  });
});
