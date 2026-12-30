export const CORRELATION_HEADER = "X-Correlation-Id";

/** Hasta 128 caracteres: letras, números, guion y guion bajo. */
const VALID_CORRELATION_ID = /^[A-Za-z0-9_-]{1,128}$/;

/** El identificador recibido si es válido, o un UUID nuevo si falta o no lo es. */
export function ensureCorrelationId(received: unknown): string {
  if (typeof received === "string" && VALID_CORRELATION_ID.test(received)) {
    return received;
  }
  return crypto.randomUUID();
}

/**
 * Devuelve el identificador de correlación de la petición: el recibido en
 * `X-Correlation-Id` si es válido, o un UUID nuevo si falta o no es válido.
 * El valor recibido se valida porque acaba en logs y cabeceras de respuesta.
 */
export function resolveCorrelationId(headers: Headers): string {
  return ensureCorrelationId(headers.get(CORRELATION_HEADER));
}
