import { randomUUID } from "node:crypto";
import { currentCorrelationId } from "@/lib/request-context";

/** Quién publica: lo ven los demás microservicios en el atributo `source`. */
export const EVENT_SOURCE = "projects-service";

/** Sobre CloudEvents 1.0 en formato JSON, como fijan los acuerdos comunes. */
export interface CloudEvent {
  specversion: "1.0";
  id: string;
  source: string;
  type: string;
  time: string;
  /** Extensión propia (RNF-14): permite seguir una operación entre microservicios. */
  correlationid: string;
  data: Record<string, unknown>;
}

/** Lo que indica quien registra un evento; el resto del sobre se rellena solo. */
export interface NewEvent {
  type: string;
  data: Record<string, unknown>;
}

/** La correlación es la de la petición en curso; fuera de una, una nueva. */
export function createCloudEvent({ type, data }: NewEvent, time: Date): CloudEvent {
  return {
    specversion: "1.0",
    id: randomUUID(),
    source: EVENT_SOURCE,
    type,
    time: time.toISOString(),
    correlationid: currentCorrelationId() ?? randomUUID(),
    data,
  };
}
