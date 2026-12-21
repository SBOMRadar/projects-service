import { z } from "zod";
import { ValidationError } from "@/lib/errors";
import { MAX_PAGE_SIZE } from "@/infrastructure/scoped-repository";

export const DEFAULT_AUDIT_PAGE_SIZE = 20;
const MAX_TEXT_LENGTH = 256;

const text = z.string().min(1).max(MAX_TEXT_LENGTH);

/** Fecha y hora ISO 8601 con zona horaria obligatoria; sin ella `to` sería ambiguo. */
const timestamp = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

/** Entero escrito en la URL. No se usa `z.coerce` porque convertiría `""` en 0. */
const integer = z
  .string()
  .regex(/^-?\d+$/, "Must be an integer")
  .transform(Number);

/**
 * Parámetros de la consulta de auditoría (RNF-16). Todos son opcionales; los filtros se
 * combinan con «y». La organización no es un parámetro: sale siempre del token.
 */
export const AuditQuerySchema = z
  .object({
    userId: text.optional(),
    action: text.optional(),
    entityType: text.optional(),
    entityId: text.optional(),
    from: timestamp.optional(),
    to: timestamp.optional(),
    limit: integer
      .pipe(z.number().min(1).max(MAX_PAGE_SIZE))
      .default(DEFAULT_AUDIT_PAGE_SIZE)
      .meta({
        type: "integer",
        minimum: 1,
        maximum: MAX_PAGE_SIZE,
        default: DEFAULT_AUDIT_PAGE_SIZE,
      }),
    offset: integer
      .pipe(z.number().min(0))
      .default(0)
      .meta({ type: "integer", minimum: 0, default: 0 }),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    path: ["from"],
    error: "`from` must not be later than `to`",
  });

export type AuditQuery = z.output<typeof AuditQuerySchema>;

const PARAMS = [
  "userId",
  "action",
  "entityType",
  "entityId",
  "from",
  "to",
  "limit",
  "offset",
] as const;

/**
 * Valida los parámetros de la URL. Solo se leen los conocidos (el resto, incluido un
 * `orgId`, se ignora) y, si un parámetro se repite, vale el primero. Lanza
 * `ValidationError` (400) con los campos inválidos.
 */
export function parseAuditQuery(searchParams: URLSearchParams): AuditQuery {
  const raw: Record<string, string> = {};
  for (const name of PARAMS) {
    const value = searchParams.get(name);
    if (value !== null) raw[name] = value;
  }

  const result = AuditQuerySchema.safeParse(raw);
  if (!result.success) {
    throw new ValidationError(
      result.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    );
  }
  return result.data;
}
