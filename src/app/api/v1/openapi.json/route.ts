import { generateOpenApiDocument } from "@/lib/openapi/document";
import { routeHandlers } from "@/lib/route-handlers";

export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = routeHandlers(
  { GET: () => Response.json(generateOpenApiDocument()) },
  { public: true },
);
