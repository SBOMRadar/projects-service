import { ServiceUnavailableError } from "./errors";
import type { Logger } from "./logger";

export interface ReadinessCheck {
  name: string;
  check: () => Promise<void>;
}

/**
 * Ejecuta todas las comprobaciones. Si alguna falla lanza un 503 que nombra las
 * dependencias caídas; el error real de cada una solo se escribe en el log.
 */
export async function runReadinessChecks(checks: ReadinessCheck[], log: Logger): Promise<void> {
  const results = await Promise.allSettled(checks.map(({ check }) => check()));

  const failed = checks.flatMap(({ name }, index) => {
    const result = results[index];
    return result.status === "rejected" ? [{ name, error: result.reason as unknown }] : [];
  });
  if (failed.length === 0) return;

  log.warn({ failed }, "Readiness check failed");
  throw new ServiceUnavailableError(
    `Dependencies not available: ${failed.map(({ name }) => name).join(", ")}.`,
  );
}
