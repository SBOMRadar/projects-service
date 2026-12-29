import { authenticate } from "./auth";
import { CORRELATION_HEADER, resolveCorrelationId } from "./correlation";
import { AppError, ForbiddenError, UnauthenticatedError } from "./errors";
import type { AuthUser } from "./jwt";
import { logger, type Logger } from "./logger";
import { metrics, routeLabel } from "./metrics";
import { hasPermission, type Permission } from "./permissions";
import { toProblemResponse } from "./problem";
import { runWithCorrelationId } from "./request-context";

/** Segundo argumento que Next.js pasa a las rutas dinámicas (p. ej. `[id]`). */
export interface RouteContext {
  params: Promise<Record<string, string | string[]>>;
}

/** Datos de la petición disponibles en una ruta pública. */
export interface PublicApiContext {
  correlationId: string;
  params: Record<string, string | string[]>;
  log: Logger;
}

/** Datos de la petición en una ruta protegida: además, el usuario autenticado. */
export interface ApiContext extends PublicApiContext {
  user: AuthUser;
}

export type PublicApiHandler = (
  request: Request,
  ctx: PublicApiContext,
) => Response | Promise<Response>;
export type ApiHandler = (request: Request, ctx: ApiContext) => Response | Promise<Response>;

interface RouteOptions {
  /** Etiqueta de la ruta en las métricas. Por defecto se deduce de la URL y los parámetros. */
  route?: string;
  /** `false` para no medir la ruta (métricas y salud: no son uso real del servicio). */
  metrics?: boolean;
}

export interface WithApiOptions extends RouteOptions {
  /** La ruta no exige JWT (salud, métricas, OpenAPI, webhooks…). */
  public: true;
}

export interface ProtectedApiOptions extends RouteOptions {
  public?: never;
  /** Permiso que debe tener el rol del token. Sin él, vale cualquier rol. */
  permission?: Permission;
}

export type WrappedHandler = (request: Request, routeContext?: RouteContext) => Promise<Response>;

/** Marca interna para que el test guardián reconozca los handlers envueltos. */
const WITH_API = Symbol.for("projects-service.withApi");

/**
 * Envuelve el handler de una ruta con lo común a toda la API: identificador de
 * correlación, logger por petición, autenticación con el JWT de Identidad y
 * conversión de errores a `application/problem+json`. Toda ruta de
 * `src/app/api` debe usarlo.
 *
 * Por defecto la ruta exige JWT y el handler recibe `ctx.user`. Una ruta pública
 * se declara con `{ public: true }` y su handler no tiene `ctx.user`.
 */
export function withApi(handler: ApiHandler, options?: ProtectedApiOptions): WrappedHandler;
export function withApi(handler: PublicApiHandler, options: WithApiOptions): WrappedHandler;
export function withApi(
  handler: ApiHandler | PublicApiHandler,
  options?: WithApiOptions | ProtectedApiOptions,
): WrappedHandler {
  const handle = async (
    correlationId: string,
    request: Request,
    routeContext?: RouteContext,
  ): Promise<Response> => {
    const { pathname } = new URL(request.url);
    let log = logger.child({ correlationId });
    const startedAt = performance.now();

    let params: Record<string, string | string[]> = {};
    let response: Response;
    try {
      // En las rutas sin parámetros Next.js entrega `params` como una promesa que
      // resuelve a `undefined`, no a un objeto vacío.
      params = (await routeContext?.params) ?? {};
      if (options?.public) {
        response = await (handler as PublicApiHandler)(request, { correlationId, params, log });
      } else {
        const user = await authenticate(request);
        log = log.child({ userId: user.userId, orgId: user.orgId });
        const permission = options?.permission;
        if (permission && !hasPermission(user.role, permission)) {
          // Qué faltaba solo se registra; la respuesta es genérica, como la del 401.
          log.debug({ permission, role: user.role }, "Permission denied");
          throw new ForbiddenError();
        }
        response = await (handler as ApiHandler)(request, { correlationId, params, log, user });
      }
    } catch (error) {
      if (error instanceof UnauthenticatedError) {
        // El motivo real del 401 solo se registra; al cliente no se le cuenta.
        log.debug({ err: error.cause }, "Authentication failed");
      } else if (!(error instanceof AppError)) {
        log.error({ err: error, method: request.method, path: pathname }, "Unhandled error");
      }
      response = toProblemResponse(error, { correlationId, instance: pathname });
    }

    if (options?.metrics !== false) {
      // Medir es secundario: un fallo aquí nunca debe romper la petición.
      try {
        const labels = {
          route: options?.route ?? routeLabel(pathname, params),
          method: request.method,
          status: String(response.status),
        };
        metrics.requests.inc(labels);
        metrics.duration.observe(labels, (performance.now() - startedAt) / 1000);
      } catch (error) {
        log.error({ err: error }, "Failed to record request metrics");
      }
    }

    // Se copia la respuesta para no depender de que sus cabeceras sean mutables.
    const headers = new Headers(response.headers);
    headers.set(CORRELATION_HEADER, correlationId);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };

  const wrapped: WrappedHandler = (request, routeContext) => {
    const correlationId = resolveCorrelationId(request.headers);
    return runWithCorrelationId(correlationId, () => handle(correlationId, request, routeContext));
  };

  Object.defineProperty(wrapped, WITH_API, { value: true });
  return wrapped;
}

export function isWithApi(handler: unknown): boolean {
  return typeof handler === "function" && Reflect.get(handler, WITH_API) === true;
}
