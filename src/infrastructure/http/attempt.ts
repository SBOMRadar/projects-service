import { BadGatewayError, GatewayTimeoutError, UpstreamUnavailableError } from "@/lib/errors";

/** Estados cuya respuesta no puede llevar cuerpo. */
const NULL_BODY_STATUSES = new Set([204, 205, 304]);

/** `Retry-After` en segundos, venga como número o como fecha HTTP. */
function retryAfterSeconds(value: string | null): number | undefined {
  if (value === null) return undefined;
  if (/^\d+$/.test(value)) return Number(value);
  // `Date.parse` admite casi cualquier cosa: solo se le pasan fechas HTTP.
  const date = /^[A-Za-z]{3}, .+ GMT$/.test(value) ? Date.parse(value) : NaN;
  return Number.isNaN(date) ? undefined : Math.max(0, Math.ceil((date - Date.now()) / 1000));
}

export interface AttemptOptions {
  service: string;
  timeoutMs: number;
}

/**
 * Un único intento contra un servicio externo. El tiempo máximo cubre la respuesta entera,
 * cuerpo incluido, y lo que se devuelve ya está en memoria. Los 5xx, los 429 y los fallos de
 * red se lanzan como `UpstreamError`; el resto de respuestas se devuelven tal cual.
 */
export async function attempt(
  url: string | URL,
  init: RequestInit,
  { service, timeoutMs }: AttemptOptions,
): Promise<Response> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;

  let response: Response;
  let body: ArrayBuffer;
  try {
    response = await fetch(url, { ...init, signal });
    body = await response.arrayBuffer();
  } catch (error) {
    // Si cancela quien llama, no es un fallo del servicio externo.
    if (init.signal?.aborted) throw error;
    if (timeout.aborted) throw new GatewayTimeoutError(service, error);
    throw new BadGatewayError(service, error);
  }

  const cause = Object.assign(new Error(`${service} responded with ${response.status}`), {
    status: response.status,
  });
  if (response.status >= 500) throw new BadGatewayError(service, cause);
  if (response.status === 429) {
    const seconds = retryAfterSeconds(response.headers.get("Retry-After"));
    throw new UpstreamUnavailableError(service, cause, seconds);
  }

  return new Response(NULL_BODY_STATUSES.has(response.status) ? null : body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}
