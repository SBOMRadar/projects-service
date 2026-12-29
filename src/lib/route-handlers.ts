import { MethodNotAllowedError } from "./errors";
import type { Permission } from "./permissions";
import {
  withApi,
  type ApiHandler,
  type ProtectedApiOptions,
  type PublicApiHandler,
  type WithApiOptions,
  type WrappedHandler,
} from "./with-api";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
type Method = (typeof METHODS)[number];

/** Opciones de una ruta protegida: las de `withApi`, con el permiso de cada método. */
type ProtectedRouteOptions = Omit<ProtectedApiOptions, "permission"> & {
  permissions?: Partial<Record<Method, Permission>>;
};

interface Handlers {
  GET: WrappedHandler;
  POST: WrappedHandler;
  PUT: WrappedHandler;
  PATCH: WrappedHandler;
  DELETE: WrappedHandler;
  OPTIONS: WrappedHandler;
}

/**
 * Construye los handlers de una ruta a partir de los métodos que implementa.
 * Los métodos que la ruta no implementa responden 405 con `problem+json` y la
 * cabecera `Allow` (Next.js, por su cuenta, devolvería un 405 vacío). `OPTIONS`
 * se exporta también para que `Allow` refleje solo los métodos reales, y es
 * siempre público: no devuelve datos y los preflight de CORS no llevan token.
 * `HEAD` lo atiende Next.js a partir de `GET`.
 *
 * La ruta exige JWT salvo que se declare `{ public: true }` (afecta a todos sus
 * métodos). En una ruta protegida, `permissions` indica el permiso de cada método; el
 * que no lo declara admite cualquier rol.
 *
 *   export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = routeHandlers({
 *     GET: listThings,
 *     POST: createThing,
 *   }, { permissions: { POST: "thing:write" } });
 */
export function routeHandlers(
  implemented: Partial<Record<Method, ApiHandler>>,
  options?: ProtectedRouteOptions,
): Handlers;
export function routeHandlers(
  implemented: Partial<Record<Method, PublicApiHandler>>,
  options: WithApiOptions,
): Handlers;
export function routeHandlers(
  implemented: Partial<Record<Method, ApiHandler | PublicApiHandler>>,
  options?: WithApiOptions | ProtectedRouteOptions,
): Handlers {
  const allowed: string[] = METHODS.filter((method) => implemented[method]);
  if (allowed.includes("GET")) allowed.push("HEAD");
  const allow = [...allowed, "OPTIONS"].join(", ");

  const notAllowed: PublicApiHandler = (request) => {
    throw new MethodNotAllowedError(request.method, allow);
  };
  const wrap = (method: Method) => {
    const handler = implemented[method] ?? notAllowed;
    if (options?.public) return withApi(handler as PublicApiHandler, options);

    // Un método no implementado responde 405 con cualquier rol.
    const permission = implemented[method] ? options?.permissions?.[method] : undefined;
    return withApi(handler as ApiHandler, {
      route: options?.route,
      metrics: options?.metrics,
      permission,
    });
  };

  return {
    GET: wrap("GET"),
    POST: wrap("POST"),
    PUT: wrap("PUT"),
    PATCH: wrap("PATCH"),
    DELETE: wrap("DELETE"),
    OPTIONS: withApi(() => new Response(null, { status: 204, headers: { Allow: allow } }), {
      public: true,
      route: options?.route,
      metrics: options?.metrics,
    }),
  };
}
