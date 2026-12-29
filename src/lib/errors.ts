/**
 * Errores de aplicación. Cada uno lleva el estado HTTP y el título que se
 * devolverán en la respuesta `application/problem+json` (RFC 9457).
 * El código de negocio lanza estos errores; `toProblemResponse` los convierte.
 */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly title: string,
    detail?: string,
    /** Cabeceras que se añaden a la respuesta de error (p. ej. `Allow`). */
    readonly headers: Record<string, string> = {},
  ) {
    super(detail ?? title);
    this.name = new.target.name;
  }
}

export interface FieldError {
  field: string;
  message: string;
}

export class ValidationError extends AppError {
  constructor(readonly errors: FieldError[]) {
    super(400, "Bad Request", "The request contains invalid data.");
  }
}

export class UnauthenticatedError extends AppError {
  /** `cause` guarda el motivo real del fallo para el log; nunca se devuelve al cliente. */
  constructor(detail = "Authentication is required.", cause?: unknown) {
    super(401, "Unauthorized", detail, { "WWW-Authenticate": "Bearer" });
    this.cause = cause;
  }
}

export class ForbiddenError extends AppError {
  constructor(detail = "You do not have permission to perform this action.") {
    super(403, "Forbidden", detail);
  }
}

export class NotFoundError extends AppError {
  constructor(detail = "The requested resource was not found.") {
    super(404, "Not Found", detail);
  }
}

export class MethodNotAllowedError extends AppError {
  constructor(method: string, allow: string) {
    super(405, "Method Not Allowed", `Method ${method} is not allowed for this resource.`, {
      Allow: allow,
    });
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(detail = "The request body is too large.") {
    super(413, "Content Too Large", detail);
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(detail = "The service is temporarily unavailable.") {
    super(503, "Service Unavailable", detail);
  }
}

/**
 * Fallo de una llamada a un servicio externo (RNF-19). El `detail` nombra el servicio y nada
 * más: la URL, las credenciales y la respuesta externa nunca llegan al cliente. El motivo
 * real va en `cause`.
 */
export abstract class UpstreamError extends AppError {
  constructor(
    readonly service: string,
    status: number,
    title: string,
    detail: string,
    cause?: unknown,
    headers: Record<string, string> = {},
  ) {
    super(status, title, detail, headers);
    this.cause = cause;
  }
}

/** El servicio externo responde con un 5xx o no se puede conectar con él. */
export class BadGatewayError extends UpstreamError {
  constructor(service: string, cause?: unknown) {
    super(service, 502, "Bad Gateway", `The ${service} service failed to respond.`, cause);
  }
}

/** El servicio externo no responde a tiempo. */
export class GatewayTimeoutError extends UpstreamError {
  constructor(service: string, cause?: unknown) {
    super(
      service,
      504,
      "Gateway Timeout",
      `The ${service} service did not respond in time.`,
      cause,
    );
  }
}

/** No se puede llamar al servicio externo por ahora (límite de peticiones o circuito abierto). */
export class UpstreamUnavailableError extends UpstreamError {
  constructor(
    service: string,
    cause?: unknown,
    /** Segundos que pide esperar el servicio; se reenvían en la cabecera `Retry-After`. */
    readonly retryAfterSeconds?: number,
  ) {
    const detail = `The ${service} service is temporarily unavailable.`;
    const headers: Record<string, string> = {};
    if (retryAfterSeconds !== undefined) headers["Retry-After"] = String(retryAfterSeconds);
    super(service, 503, "Service Unavailable", detail, cause, headers);
  }
}

/** El circuito del servicio está abierto: no se le ha llamado. */
export class CircuitOpenError extends UpstreamUnavailableError {
  constructor(service: string, retryAfterSeconds?: number) {
    super(service, new Error(`${service} circuit is open`), retryAfterSeconds);
  }
}
