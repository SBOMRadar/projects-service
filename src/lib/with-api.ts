import { CORRELATION_HEADER, resolveCorrelationId } from "./correlation";
import { AppError } from "./errors";
import { logger, type Logger } from "./logger";
import { toProblemResponse } from "./problem";

/** Segundo argumento que Next.js pasa a las rutas dinámicas (p. ej. `[id]`). */
export interface RouteContext {
  params: Promise<Record<string, string | string[]>>;
}

/** Datos de la petición que `withApi` pone a disposición del handler. */
export interface ApiContext {
  correlationId: string;
  params: Record<string, string | string[]>;
  log: Logger;
}

export type ApiHandler = (request: Request, ctx: ApiContext) => Response | Promise<Response>;

/** Marca interna para que el test guardián reconozca los handlers envueltos. */
const WITH_API = Symbol.for("projects-service.withApi");

/**
 * Envuelve el handler de una ruta con lo común a toda la API:
 * identificador de correlación, logger por petición y conversión de errores
 * a `application/problem+json`. Toda ruta de `src/app/api` debe usarlo.
 */
export function withApi(handler: ApiHandler) {
  const wrapped = async (request: Request, routeContext?: RouteContext) => {
    const correlationId = resolveCorrelationId(request.headers);
    const { pathname } = new URL(request.url);
    const log = logger.child({ correlationId });

    let response: Response;
    try {
      const params = routeContext ? await routeContext.params : {};
      response = await handler(request, { correlationId, params, log });
    } catch (error) {
      if (!(error instanceof AppError)) {
        log.error({ err: error, method: request.method, path: pathname }, "Unhandled error");
      }
      response = toProblemResponse(error, { correlationId, instance: pathname });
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

  Object.defineProperty(wrapped, WITH_API, { value: true });
  return wrapped;
}

export function isWithApi(handler: unknown): boolean {
  return typeof handler === "function" && Reflect.get(handler, WITH_API) === true;
}
