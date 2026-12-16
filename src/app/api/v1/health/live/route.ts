import { routeHandlers } from "@/lib/route-handlers";

/** El proceso responde. No toca ninguna dependencia: un fallo externo no debe reiniciarlo. */
export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = routeHandlers(
  {
    GET: () => Response.json({ status: "ok" }),
  },
  // Las consultas del orquestador no cuentan como uso real del servicio.
  { public: true, metrics: false },
);
