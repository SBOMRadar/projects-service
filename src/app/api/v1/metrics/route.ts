import { countPendingEvents } from "@/infrastructure/events/outbox";
import { metrics } from "@/lib/metrics";
import { routeHandlers } from "@/lib/route-handlers";

/** Si MongoDB no responde se omite el dato: el resto de métricas sigue haciendo falta. */
async function updatePendingEvents(): Promise<void> {
  try {
    metrics.eventsPending.set(await countPendingEvents());
  } catch {
    metrics.eventsPending.remove();
  }
}

export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = routeHandlers(
  {
    GET: async () => {
      await updatePendingEvents();
      return new Response(await metrics.registry.metrics(), {
        headers: { "Content-Type": metrics.registry.contentType },
      });
    },
  },
  // Las consultas de Prometheus no cuentan como uso real del servicio.
  { public: true, metrics: false },
);
