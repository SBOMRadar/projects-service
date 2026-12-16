import { metrics } from "@/lib/metrics";
import { routeHandlers } from "@/lib/route-handlers";

export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = routeHandlers(
  {
    GET: async () =>
      new Response(await metrics.registry.metrics(), {
        headers: { "Content-Type": metrics.registry.contentType },
      }),
  },
  // Las consultas de Prometheus no cuentan como uso real del servicio.
  { public: true, metrics: false },
);
