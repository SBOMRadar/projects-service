import { OpenAPIRegistry, extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";

extendZodWithOpenApi(z);

/**
 * Registro único donde cada capacidad declara sus endpoints (ver `base.ts`).
 * `document.ts` lo convierte en el documento OpenAPI.
 */
export const registry = new OpenAPIRegistry();

registry.registerComponent("securitySchemes", "bearerAuth", {
  type: "http",
  scheme: "bearer",
  bearerFormat: "JWT",
  description:
    "JWT emitido por Identidad. Todas las rutas lo exigen salvo las marcadas como públicas.",
});

/** Cuerpo de todos los errores (RFC 9457). */
export const ProblemSchema = z
  .object({
    type: z.string().describe("Tipo de problema; `about:blank` si no hay uno específico"),
    title: z.string(),
    status: z.number().int(),
    detail: z.string(),
    instance: z.string().describe("Ruta de la petición que ha fallado"),
    correlationId: z.string().describe("Identificador de correlación de la petición"),
    errors: z
      .array(z.object({ field: z.string(), message: z.string() }))
      .optional()
      .describe("Campos inválidos (solo en errores de validación)"),
  })
  .openapi("Problem");

const correlationHeader = {
  "X-Correlation-Id": {
    description: "Identificador de correlación de la petición (el recibido o uno generado)",
    schema: { type: "string" as const },
  },
};

/** Respuesta de error con el cuerpo `problem+json` común. */
export function problemResponse(description: string) {
  return {
    description,
    headers: correlationHeader,
    content: { "application/problem+json": { schema: ProblemSchema } },
  };
}

/** Cabeceras que llevan todas las respuestas correctas. */
export const successHeaders = correlationHeader;

export const unauthorized = problemResponse("Falta el token, no es válido o ha caducado");
export const forbidden = problemResponse("El rol del token no permite la operación");
export const identityUnavailable = problemResponse(
  "No se puede verificar el token porque Identidad no responde; se puede reintentar",
);
export const internalError = problemResponse("Error inesperado del servicio");
