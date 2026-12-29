import {
  BadGatewayError,
  GatewayTimeoutError,
  UpstreamError,
  UpstreamUnavailableError,
} from "@/lib/errors";
import { logger } from "@/lib/logger";
import { metrics, type CircuitStateName, type UpstreamOutcome } from "@/lib/metrics";
import { currentCorrelationId } from "@/lib/request-context";

/** Valor de `upstream_circuit_state` para cada estado. */
const CIRCUIT_VALUES: Record<CircuitStateName, number> = { closed: 0, "half-open": 1, open: 2 };

function fields(service: string, extra: Record<string, unknown> = {}) {
  return { service, correlationId: currentCorrelationId(), ...extra };
}

function outcomeOf(error: unknown): UpstreamOutcome | undefined {
  if (error instanceof GatewayTimeoutError) return "timeout";
  if (error instanceof BadGatewayError) return "error";
  if (error instanceof UpstreamUnavailableError) return "rate_limited";
  return undefined;
}

/**
 * Motivo de un fallo sin mensajes de error, que pueden llevar la URL: el estado HTTP, el
 * código de red (`ECONNREFUSED`…) o el tipo del error.
 */
function reasonOf(error: UpstreamError) {
  const cause = error.cause as
    { status?: number; name?: string; cause?: { code?: string } } | undefined;
  return cause?.status ?? cause?.cause?.code ?? cause?.name;
}

/** Cuenta el intento y escribe en el log si falla. Una cancelación no se cuenta. */
export async function observeAttempt<T>(service: string, attempt: () => Promise<T>): Promise<T> {
  try {
    const result = await attempt();
    metrics.upstreamAttempts.inc({ service, outcome: "ok" });
    return result;
  } catch (error) {
    const outcome = outcomeOf(error);
    if (outcome) {
      metrics.upstreamAttempts.inc({ service, outcome });
      const reason = reasonOf(error as UpstreamError);
      logger.warn(fields(service, { outcome, reason }), "Upstream attempt failed");
    }
    throw error;
  }
}

export function retrying(service: string, retry: number, waitMs: number): void {
  metrics.upstreamRetries.inc({ service });
  logger.debug(fields(service, { retry, waitMs: Math.round(waitMs) }), "Retrying upstream call");
}

export function circuitChanged(service: string, state: CircuitStateName): void {
  metrics.upstreamCircuit.set({ service }, CIRCUIT_VALUES[state]);
  const level = state === "open" ? "warn" : "info";
  logger[level](fields(service, { state }), "Upstream circuit changed");
}
