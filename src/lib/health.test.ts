import { describe, expect, it, vi } from "vitest";
import { ServiceUnavailableError } from "./errors";
import { runReadinessChecks } from "./health";

const log = { warn: vi.fn() } as unknown as Parameters<typeof runReadinessChecks>[1];

describe("runReadinessChecks", () => {
  it("no hace nada si todas las comprobaciones pasan", async () => {
    await expect(
      runReadinessChecks([{ name: "a", check: async () => {} }], log),
    ).resolves.toBeUndefined();
  });

  it("lanza un 503 que nombra solo las dependencias caídas, sin su error real", async () => {
    const checks = [
      { name: "mongodb", check: async () => {} },
      { name: "github", check: () => Promise.reject(new Error("password=secret")) },
      { name: "identity", check: () => Promise.reject(new Error("timeout")) },
    ];

    const error = await runReadinessChecks(checks, log).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect((error as ServiceUnavailableError).message).toBe(
      "Dependencies not available: github, identity.",
    );
    expect((error as ServiceUnavailableError).message).not.toContain("secret");
  });

  it("registra en el log el error real de cada dependencia caída", async () => {
    const warn = vi.fn();
    const cause = new Error("connection refused");

    await runReadinessChecks([{ name: "mongodb", check: () => Promise.reject(cause) }], {
      warn,
    } as unknown as Parameters<typeof runReadinessChecks>[1]).catch(() => undefined);

    expect(warn).toHaveBeenCalledWith(
      { failed: [{ name: "mongodb", error: cause }] },
      "Readiness check failed",
    );
  });
});
