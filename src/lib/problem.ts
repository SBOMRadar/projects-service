import { AppError, ValidationError } from "./errors";

export const PROBLEM_CONTENT_TYPE = "application/problem+json";

export interface ProblemContext {
  /** Identificador de correlación de la petición. */
  correlationId: string;
  /** Ruta de la petición que ha fallado. */
  instance: string;
}

/**
 * Convierte cualquier error en una respuesta `application/problem+json`.
 * Los errores que no son de aplicación producen un 500 genérico: su mensaje
 * puede contener detalles internos y nunca se devuelve al cliente.
 */
export function toProblemResponse(error: unknown, ctx: ProblemContext): Response {
  const appError =
    error instanceof AppError
      ? error
      : new AppError(500, "Internal Server Error", "An unexpected error occurred.");

  const body: Record<string, unknown> = {
    type: "about:blank",
    title: appError.title,
    status: appError.status,
    detail: appError.message,
    instance: ctx.instance,
    correlationId: ctx.correlationId,
  };

  if (appError instanceof ValidationError) {
    body.errors = appError.errors;
  }

  return new Response(JSON.stringify(body), {
    status: appError.status,
    headers: { ...appError.headers, "Content-Type": PROBLEM_CONTENT_TYPE },
  });
}
