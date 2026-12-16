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
  constructor(detail = "Authentication is required.") {
    super(401, "Unauthorized", detail);
  }
}

export class NotFoundError extends AppError {
  constructor(detail = "The requested resource was not found.") {
    super(404, "Not Found", detail);
  }
}
