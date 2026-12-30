import type { EventHandler } from "./consumer";

/**
 * Eventos que consume el servicio: un handler por `type`. Cada uno que se añada aquí enlaza su
 * `type` con la cola del servicio al arrancar.
 */
export const eventHandlers: Record<string, EventHandler> = {};
