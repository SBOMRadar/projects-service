export const CORRELATION_HEADER = "X-Correlation-Id";

/** Hasta 128 caracteres: letras, números, guion y guion bajo. */
const VALID_CORRELATION_ID = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * Devuelve el identificador de correlación de la petición: el recibido en
 * `X-Correlation-Id` si es válido, o un UUID nuevo si falta o no es válido.
 * El valor recibido se valida porque acaba en logs y cabeceras de respuesta.
 */
export function resolveCorrelationId(headers: Headers): string {
  const received = headers.get(CORRELATION_HEADER);
  if (received !== null && VALID_CORRELATION_ID.test(received)) {
    return received;
  }
  return crypto.randomUUID();
}
