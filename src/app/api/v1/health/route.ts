import { routeHandlers } from "@/lib/route-handlers";

export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = routeHandlers(
  {
    GET: () => Response.json({ status: "ok" }),
  },
  // Las consultas del orquestador no cuentan como uso real del servicio.
  { public: true, metrics: false },
);
