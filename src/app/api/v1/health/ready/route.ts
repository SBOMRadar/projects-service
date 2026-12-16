import { readinessChecks } from "@/infrastructure/readiness";
import { runReadinessChecks } from "@/lib/health";
import { routeHandlers } from "@/lib/route-handlers";

/** El servicio puede atender peticiones: sus dependencias críticas responden. */
export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = routeHandlers(
  {
    GET: async (_request, ctx) => {
      await runReadinessChecks(readinessChecks, ctx.log);
      return Response.json({ status: "ok" });
    },
  },
  { public: true, metrics: false },
);
