import { z } from "zod";
import { internalError, problemResponse, registry, successHeaders } from "./registry";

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
