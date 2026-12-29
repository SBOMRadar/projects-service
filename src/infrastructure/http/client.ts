import { attempt } from "./attempt";
import { withRetries } from "./retry";

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_RETRIES = 2;
const DEFAULT_MAX_RETRY_AFTER_MS = 10_000;
/** Métodos que solo leen: repetirlos no cambia nada en el servicio externo. */
const READ_METHODS = new Set(["GET", "HEAD"]);

export interface HttpClientOptions {
  /** Tiempo máximo de cada intento, con el cuerpo incluido. */
  timeoutMs?: number;
  /** Reintentos tras el primer intento, en las llamadas que se pueden repetir. */
  retries?: number;
  /** Si un 429 pide esperar más que esto, no se reintenta. */
  maxRetryAfterMs?: number;
}

export interface HttpRequestInit extends RequestInit {
  /** Permite reintentar una llamada que no es `GET` ni `HEAD` porque repetirla no duplica nada. */
  safeToRetry?: boolean;
}

export interface HttpClient {
  fetch(url: string | URL, init?: HttpRequestInit): Promise<Response>;
}

/**
 * Cliente para un servicio externo (RNF-08). `service` es el nombre con el que aparece en los
 * errores, por ejemplo `github`. Toda llamada saliente debe pasar por un cliente de estos.
 */
export function createHttpClient(service: string, options: HttpClientOptions = {}): HttpClient {
  const {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retries = DEFAULT_RETRIES,
    maxRetryAfterMs = DEFAULT_MAX_RETRY_AFTER_MS,
  } = options;

  return {
    fetch: (url, { safeToRetry = false, ...init } = {}) => {
      const repeatable = safeToRetry || READ_METHODS.has((init.method ?? "GET").toUpperCase());
      return withRetries(() => attempt(url, init, { service, timeoutMs }), {
        retries: repeatable ? retries : 0,
        maxRetryAfterMs,
        signal: init.signal,
      });
    },
  };
}
