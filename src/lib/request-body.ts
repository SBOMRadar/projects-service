import { PayloadTooLargeError } from "./errors";

/**
 * Lee el cuerpo de una petición sin pasar de `maxBytes`. No se fía solo de
 * `Content-Length`, que puede faltar o mentir: cuenta los bytes según llegan y
 * deja de leer en cuanto se supera el límite.
 */
export async function readBody(request: Request, maxBytes: number): Promise<Uint8Array> {
  if (Number(request.headers.get("Content-Length")) > maxBytes) throw new PayloadTooLargeError();
  if (!request.body) return new Uint8Array();

  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body.getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    size += next.value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new PayloadTooLargeError();
    }
    chunks.push(next.value);
  }
  return Buffer.concat(chunks);
}
