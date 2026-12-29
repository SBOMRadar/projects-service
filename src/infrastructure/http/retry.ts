import { BadGatewayError, GatewayTimeoutError } from "@/lib/errors";

/** Espera antes del primer reintento; se duplica en cada uno de los siguientes. */
const BASE_DELAY_MS = 500;

export interface RetryOptions {
  retries: number;
  /** Señal de quien llama: si cancela, no se hacen más intentos. */
  signal?: AbortSignal | null;
}

/** Entre la mitad y el total de la espera, para que no reintenten todos a la vez. */
function delayMs(retry: number): number {
  const max = BASE_DELAY_MS * 2 ** (retry - 1);
  return max * (0.5 + Math.random() * 0.5);
}

/** Repite la operación mientras falle por red, por tiempo o con un 5xx. */
export async function withRetries<T>(
  operation: () => Promise<T>,
  { retries, signal }: RetryOptions,
): Promise<T> {
  for (let retry = 1; ; retry++) {
    try {
      return await operation();
    } catch (error) {
      const transient = error instanceof BadGatewayError || error instanceof GatewayTimeoutError;
      if (!transient || retry > retries) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs(retry)));
    signal?.throwIfAborted();
  }
}
