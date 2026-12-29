import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Comprueba la cabecera `X-Hub-Signature-256` de un webhook de GitHub: el
 * HMAC-SHA256 del cuerpo, calculado con el secreto del webhook, en hexadecimal y
 * con el prefijo `sha256=`.
 *
 * `rawBody` debe ser el cuerpo tal como llegó: si se interpreta el JSON y se
 * vuelve a serializar, cambian los bytes y la firma deja de coincidir.
 */
export function verifyGithubSignature(
  rawBody: Uint8Array | string,
  signatureHeader: string | null,
  secret: string,
): boolean {
  if (!signatureHeader) return false;

  const expected = Buffer.from(
    `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`,
  );
  const received = Buffer.from(signatureHeader);

  // La comparación en tiempo constante evita que la duración de la respuesta
  // revele cuántos caracteres de la firma se han acertado.
  return received.length === expected.length && timingSafeEqual(received, expected);
}
