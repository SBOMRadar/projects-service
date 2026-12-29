import {
  BadGatewayError,
  CircuitOpenError,
  GatewayTimeoutError,
  UpstreamUnavailableError,
} from "@/lib/errors";

/** Espera antes del primer reintento; se duplica en cada uno de los siguientes. */
const BASE_DELAY_MS = 500;

export interface RetryOptions {
  retries: number;
  /** Espera máxima que se acepta de un `Retry-After`. */
  maxRetryAfterMs: number;
  /** Señal de quien llama: si cancela, no se hacen más intentos. */
  signal?: AbortSignal | null;
  /** Se llama antes de cada espera. */
  onRetry?: (retry: number, waitMs: number) => void;
}

/** Entre la mitad y el total de la espera, para que no reintenten todos a la vez. */
function delayMs(retry: number): number {
  const max = BASE_DELAY_MS * 2 ** (retry - 1);
  return max * (0.5 + Math.random() * 0.5);
}

/** Cuánto esperar antes de repetir tras este error; `undefined` si no hay que repetir. */
function waitMs(error: unknown, retry: number, maxRetryAfterMs: number): number | undefined {
  if (error instanceof BadGatewayError || error instanceof GatewayTimeoutError) {
    return delayMs(retry);
  }
  // Con el circuito abierto no se insiste, por corta que sea la espera.
  if (error instanceof CircuitOpenError) return undefined;
  // Un 429 solo se repite si dice cuánto esperar, y no es demasiado.
  if (error instanceof UpstreamUnavailableError && error.retryAfterSeconds !== undefined) {
    const ms = error.retryAfterSeconds * 1000;
    return ms <= maxRetryAfterMs ? ms : undefined;
  }
  return undefined;
}

/** Repite la operación ante un fallo pasajero o un límite de peticiones con espera corta. */
export async function withRetries<T>(
  operation: () => Promise<T>,
  { retries, maxRetryAfterMs, signal, onRetry }: RetryOptions,
): Promise<T> {
  for (let retry = 1; ; retry++) {
    let wait: number | undefined;
    try {
      return await operation();
    } catch (error) {
      wait = retry > retries ? undefined : waitMs(error, retry, maxRetryAfterMs);
      if (wait === undefined) throw error;
    }
    onRetry?.(retry, wait);
    await new Promise((resolve) => setTimeout(resolve, wait));
    signal?.throwIfAborted();
  }
}
