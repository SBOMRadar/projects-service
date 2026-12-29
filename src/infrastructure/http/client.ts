import { attempt } from "./attempt";

const DEFAULT_TIMEOUT_MS = 5000;

export interface HttpClientOptions {
  /** Tiempo máximo de cada intento, con el cuerpo incluido. */
  timeoutMs?: number;
}

export interface HttpClient {
  fetch(url: string | URL, init?: RequestInit): Promise<Response>;
}

/**
 * Cliente para un servicio externo (RNF-08). `service` es el nombre con el que aparece en los
 * errores, por ejemplo `github`. Toda llamada saliente debe pasar por un cliente de estos.
 */
export function createHttpClient(service: string, options: HttpClientOptions = {}): HttpClient {
  const { timeoutMs = DEFAULT_TIMEOUT_MS } = options;

  return {
    fetch: (url, init = {}) => attempt(url, init, { service, timeoutMs }),
  };
}
