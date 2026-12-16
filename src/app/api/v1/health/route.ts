import { routeHandlers } from "@/lib/route-handlers";

export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = routeHandlers(
  {
    GET: () => Response.json({ status: "ok" }),
  },
  { public: true },
);
