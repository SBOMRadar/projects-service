import { z } from "zod";
import { AuditQuerySchema } from "@/services/audit-query";
import { internalError, problemResponse, registry, successHeaders, unauthorized } from "./registry";

/** Endpoints de la capacidad `base`: salud, métricas y el propio documento OpenAPI. */

const HealthStatus = z.object({ status: z.literal("ok") }).openapi("HealthStatus");

registry.registerPath({
  method: "get",
  path: "/api/v1/health/live",
  summary: "El proceso responde",
  description: "No comprueba ninguna dependencia: un fallo externo no debe provocar reinicios.",
  tags: ["Salud"],
  security: [],
  responses: {
    200: {
      description: "El servicio está vivo",
      headers: successHeaders,
      content: { "application/json": { schema: HealthStatus } },
    },
    500: internalError,
  },
});

registry.registerPath({
  method: "get",
  path: "/api/v1/health/ready",
  summary: "El servicio puede atender peticiones",
  description: "Comprueba las dependencias críticas (MongoDB).",
  tags: ["Salud"],
  security: [],
  responses: {
    200: {
      description: "Las dependencias responden",
      headers: successHeaders,
      content: { "application/json": { schema: HealthStatus } },
    },
    503: problemResponse("Alguna dependencia crítica no responde; el detalle la nombra"),
    500: internalError,
  },
});

registry.registerPath({
  method: "get",
  path: "/api/v1/metrics",
  summary: "Métricas para Prometheus",
  description:
    "Peticiones por ruta, método y estado, su duración y métricas del proceso. No debe publicarse fuera de la red interna.",
  tags: ["Operación"],
  security: [],
  responses: {
    200: {
      description: "Métricas en formato Prometheus",
      headers: successHeaders,
      content: { "text/plain": { schema: z.string() } },
    },
    500: internalError,
  },
});

registry.registerPath({
  method: "get",
  path: "/api/v1/openapi.json",
  summary: "Documento OpenAPI de la API",
  tags: ["Operación"],
  security: [],
  responses: {
    200: {
      description: "Este documento",
      headers: successHeaders,
      content: { "application/json": { schema: z.looseObject({}) } },
    },
    500: internalError,
  },
});

const AuditEntrySchema = z
  .object({
    _id: z.string(),
    orgId: z.string(),
    userId: z.string().describe("`sub` del usuario que realizó la acción"),
    action: z.string(),
    entityType: z.string(),
    entityId: z.string(),
    correlationId: z.string(),
    createdAt: z.iso.datetime(),
    details: z.record(z.string(), z.unknown()).optional(),
  })
  .openapi("AuditEntry");

const AuditPageSchema = z
  .object({
    items: z.array(AuditEntrySchema),
    total: z.number().int().describe("Registros que cumplen la consulta, en todas las páginas"),
    limit: z.number().int().describe("Tamaño de página aplicado"),
    offset: z.number().int().describe("Desplazamiento aplicado"),
  })
  .openapi("AuditPage");

registry.registerPath({
  method: "get",
  path: "/api/v1/audit-log",
  summary: "Consulta el registro de auditoría",
  description:
    "Registros de la organización del token, del más reciente al más antiguo. Los filtros se combinan con «y»; `from` y `to` son inclusivos y deben llevar zona horaria. Cualquier usuario autenticado de la organización puede consultarlo.",
  tags: ["Auditoría"],
  request: { query: AuditQuerySchema },
  responses: {
    200: {
      description: "Una página de registros",
      headers: successHeaders,
      content: { "application/json": { schema: AuditPageSchema } },
    },
    400: problemResponse("Algún parámetro no es válido; `errors` lista los campos"),
    401: unauthorized,
    500: internalError,
  },
});
