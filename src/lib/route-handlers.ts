import { MethodNotAllowedError } from "./errors";
import { withApi, type ApiHandler } from "./with-api";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
type Method = (typeof METHODS)[number];

/**
 * Construye los handlers de una ruta a partir de los métodos que implementa.
 * Los métodos que la ruta no implementa responden 405 con `problem+json` y la
 * cabecera `Allow` (Next.js, por su cuenta, devolvería un 405 vacío). `OPTIONS`
 * se exporta también para que `Allow` refleje solo los métodos reales.
 * `HEAD` lo atiende Next.js a partir de `GET`.
 *
 *   export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = routeHandlers({
 *     GET: listThings,
 *     POST: createThing,
 *   });
 */
export function routeHandlers(implemented: Partial<Record<Method, ApiHandler>>) {
  const allowed: string[] = METHODS.filter((method) => implemented[method]);
  if (allowed.includes("GET")) allowed.push("HEAD");
  const allow = [...allowed, "OPTIONS"].join(", ");

  const notAllowed: ApiHandler = (request) => {
    throw new MethodNotAllowedError(request.method, allow);
  };

  return {
    GET: withApi(implemented.GET ?? notAllowed),
    POST: withApi(implemented.POST ?? notAllowed),
    PUT: withApi(implemented.PUT ?? notAllowed),
    PATCH: withApi(implemented.PATCH ?? notAllowed),
    DELETE: withApi(implemented.DELETE ?? notAllowed),
    OPTIONS: withApi(() => new Response(null, { status: 204, headers: { Allow: allow } })),
  };
}
