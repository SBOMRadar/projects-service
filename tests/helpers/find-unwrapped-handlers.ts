import { isWithApi } from "@/lib/with-api";

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

/**
 * Recibe los módulos `route.ts` (ruta del archivo → exportaciones) y devuelve
 * los handlers HTTP que no están envueltos con `withApi`, como `archivo: GET`.
 */
export function findUnwrappedHandlers(modules: Record<string, Record<string, unknown>>): string[] {
  return Object.entries(modules).flatMap(([file, exports]) =>
    HTTP_METHODS.filter((method) => method in exports && !isWithApi(exports[method])).map(
      (method) => `${file}: ${method}`,
    ),
  );
}
