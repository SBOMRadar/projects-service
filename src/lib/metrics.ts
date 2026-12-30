import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from "prom-client";

interface Metrics {
  registry: Registry;
  requests: Counter<"route" | "method" | "status">;
  duration: Histogram<"route" | "method" | "status">;
  /** Registros de auditoría que no se guardaron (RNF-16). */
  auditFailures: Counter<"reason">;
  /** Intentos contra servicios externos (RNF-15). */
  upstreamAttempts: Counter<"service" | "outcome">;
  upstreamRetries: Counter<"service">;
  /** 0 cerrado, 1 a prueba, 2 abierto. */
  upstreamCircuit: Gauge<"service">;
  /** Eventos (RNF-15). Los pendientes los cuenta `/metrics` al consultarlo. */
  eventsPending: Gauge;
  eventsPublished: Counter<"result">;
  eventsConsumed: Counter<"result">;
}

export type UpstreamOutcome = "ok" | "error" | "timeout" | "rate_limited";
export type CircuitStateName = "closed" | "half-open" | "open";

/** Por qué un registro de auditoría no se guardó. */
export type AuditFailureReason = "write_error" | "invalid_action";

export type PublishResult = "ok" | "failed";
export type ConsumeResult = "processed" | "repeated" | "failed" | "dead_letter";

/** Contador por resultado con todas sus series a cero desde el principio. */
function resultCounter(registry: Registry, name: string, help: string, results: string[]) {
  const counter = new Counter({ name, help, labelNames: ["result"], registers: [registry] });
  for (const result of results) counter.inc({ result }, 0);
  return counter;
}

function createMetrics(): Metrics {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry });

  return {
    registry,
    requests: new Counter({
      name: "http_requests_total",
      help: "Total de peticiones HTTP atendidas",
      labelNames: ["route", "method", "status"],
      registers: [registry],
    }),
    duration: new Histogram({
      name: "http_request_duration_seconds",
      help: "Duración de las peticiones HTTP en segundos",
      labelNames: ["route", "method", "status"],
      registers: [registry],
    }),
    auditFailures: new Counter({
      name: "audit_record_failures_total",
      help: "Registros de auditoría que no se pudieron guardar",
      labelNames: ["reason"],
      registers: [registry],
    }),
    upstreamAttempts: new Counter({
      name: "upstream_attempts_total",
      help: "Intentos contra servicios externos, por resultado",
      labelNames: ["service", "outcome"],
      registers: [registry],
    }),
    upstreamRetries: new Counter({
      name: "upstream_retries_total",
      help: "Reintentos contra servicios externos",
      labelNames: ["service"],
      registers: [registry],
    }),
    upstreamCircuit: new Gauge({
      name: "upstream_circuit_state",
      help: "Estado del circuito de cada servicio: 0 cerrado, 1 a prueba, 2 abierto",
      labelNames: ["service"],
      registers: [registry],
    }),
    eventsPending: new Gauge({
      name: "events_pending",
      help: "Eventos del outbox sin publicar",
      registers: [registry],
    }),
    eventsPublished: resultCounter(registry, "events_published_total", "Publicaciones de eventos", [
      "ok",
      "failed",
    ]),
    eventsConsumed: resultCounter(registry, "events_consumed_total", "Consumos de eventos", [
      "processed",
      "repeated",
      "failed",
      "dead_letter",
    ]),
  };
}

/**
 * Next.js puede cargar un mismo módulo más de una vez (un paquete por ruta, recargas
 * en desarrollo) y cada copia tendría su propio registro. Guardarlo en `globalThis`
 * garantiza un único registro por proceso.
 */
const KEY = Symbol.for("projects-service.metrics");
const globalWithMetrics = globalThis as typeof globalThis & { [KEY]?: Metrics };

export const metrics: Metrics = (globalWithMetrics[KEY] ??= createMetrics());

/** Etiqueta de las rutas que no existen: evita una serie por cada URL inventada. */
export const UNMATCHED_ROUTE = "unmatched";

/**
 * Devuelve la ruta como patrón (`/api/v1/projects/{id}`) sustituyendo en la URL
 * cada valor de los parámetros que entrega Next.js. Se comparan los valores
 * decodificados para que un id con caracteres especiales no escape a la sustitución.
 */
export function routeLabel(pathname: string, params: Record<string, string | string[]>): string {
  const names = new Map<string, string>();
  for (const [name, value] of Object.entries(params)) {
    if (typeof value === "string") names.set(value, name);
  }

  return pathname
    .split("/")
    .map((segment) => {
      const name = names.get(safeDecode(segment));
      return name ? `{${name}}` : segment;
    })
    .join("/");
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}
