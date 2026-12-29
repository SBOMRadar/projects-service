import { routeHandlers } from "@/lib/route-handlers";
import { listAudit } from "@/services/audit";
import { parseAuditQuery } from "@/services/audit-query";

/**
 * Consulta del registro de auditoría de la organización del token (RNF-16). La organización
 * sale solo de `ctx.user.orgId`: `parseAuditQuery` ignora cualquier otra que llegue en la URL.
 * Solo la consultan los roles con `audit:read`.
 */
export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = routeHandlers(
  {
    GET: async (request, ctx) => {
      const query = parseAuditQuery(new URL(request.url).searchParams);
      return Response.json(await listAudit(ctx, query));
    },
  },
  { permissions: { GET: "audit:read" } },
);
