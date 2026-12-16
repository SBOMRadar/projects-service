import { withApi } from "@/lib/with-api";

export const GET = withApi(() => Response.json({ status: "ok" }));
