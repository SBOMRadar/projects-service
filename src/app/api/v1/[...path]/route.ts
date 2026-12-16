import { NotFoundError } from "@/lib/errors";
import { UNMATCHED_ROUTE } from "@/lib/metrics";
import { withApi } from "@/lib/with-api";

/**
 * Cualquier ruta de /api/v1 que no exista cae aquí y responde 404 con el formato
 * de error común (sin esto, Next.js devolvería su página 404 en HTML).
 * Las rutas reales tienen prioridad sobre este comodín.
 */
const notFound = withApi(
  () => {
    throw new NotFoundError("The requested route does not exist.");
  },
  // Cualquier URL inventada llega aquí: una sola etiqueta evita una serie por URL.
  { public: true, route: UNMATCHED_ROUTE },
);

export const GET = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
export const OPTIONS = notFound;
