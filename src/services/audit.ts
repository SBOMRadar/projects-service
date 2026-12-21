import type { Db, Filter, MongoClient } from "mongodb";
import { getDb } from "@/infrastructure/mongo";
import { ScopedRepository, type OrgOwned, type Page } from "@/infrastructure/scoped-repository";
import { metrics, type AuditFailureReason } from "@/lib/metrics";
import type { ApiContext } from "@/lib/with-api";
import type { AuditQuery } from "./audit-query";

/**
 * Acciones que se pueden auditar (RNF-16). Cada issue que audite algo añade aquí las suyas,
 * con el formato `entidad.verbo` (p. ej. `repository.unlinked`). Está vacío a propósito: B7
 * solo deja listo el componente.
 */
export const AUDIT_ACTIONS = [] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_COLLECTION = "audit_log";

/**
 * Índice de las consultas de auditoría (B8): la organización, y dentro de ella las fechas de
 * más reciente a más antigua. `_id` va el último para desempatar registros con la misma
 * fecha, de modo que las páginas salgan del índice en orden, sin ordenar en memoria.
 */
export const AUDIT_INDEX = { orgId: 1, createdAt: -1, _id: -1 } as const;

/**
 * Creaciones de índices ya lanzadas, por cliente y base de datos. No se puede memorizar por
 * `Db`: `client.db()` devuelve un objeto nuevo en cada llamada.
 */
const indexCreations = new WeakMap<MongoClient, Map<string, Promise<void>>>();

/**
 * Crea el índice de la auditoría una sola vez por proceso. `createIndex` es idempotente, así
 * que no importa que cada instancia del servicio lo intente. Si falla, el fallo no se
 * memoriza: la siguiente llamada lo reintenta.
 */
export function ensureAuditIndexes(db: Db): Promise<void> {
  let byName = indexCreations.get(db.client);
  if (!byName) {
    byName = new Map();
    indexCreations.set(db.client, byName);
  }

  let pending = byName.get(db.databaseName);
  if (!pending) {
    const created = byName;
    pending = db
      .collection(AUDIT_COLLECTION)
      .createIndex(AUDIT_INDEX)
      .then(() => undefined)
      .catch((error: unknown) => {
        created.delete(db.databaseName);
        throw error;
      });
    byName.set(db.databaseName, pending);
  }
  return pending;
}

/**
 * Registro de auditoría tal y como se guarda. `action` es un texto y no un `AuditAction`
 * porque el catálogo puede cambiar con el tiempo y un registro antiguo debe seguir siendo
 * legible aunque su acción ya no esté en él.
 */
export interface AuditEntry extends OrgOwned {
  /** `sub` del token del usuario que realizó la acción. */
  userId: string;
  action: string;
  entityType: string;
  entityId: string;
  correlationId: string;
  createdAt: Date;
  /** Información adicional opcional. B7 no la rellena. */
  details?: Record<string, unknown>;
}

/** Lo que quien registra indica. Usuario, organización y correlación salen del `ctx`. */
export interface AuditInput<A extends string = AuditAction> {
  action: A;
  entityType: string;
  entityId: string;
  details?: Record<string, unknown>;
}

/** Los datos del `ctx` de `withApi` que necesita el registro. */
export type AuditContext = Pick<ApiContext, "user" | "correlationId" | "log">;

/**
 * Crea la función que registra acciones. Existe para poder probar la lógica con un
 * catálogo y una base de datos de prueba, mientras `AUDIT_ACTIONS` siga vacío.
 */
export function createAuditRecorder<A extends string>(
  actions: readonly A[],
  getDatabase: () => Promise<Db> = getDb,
) {
  const allowed: ReadonlySet<string> = new Set(actions);

  return async function record(ctx: AuditContext, input: AuditInput<A>): Promise<void> {
    // Nunca lanza: un fallo de auditoría no debe tumbar la acción auditada.
    try {
      // Los tipos ya impiden una acción ajena al catálogo; esto cubre un `as` o JavaScript.
      if (!allowed.has(input.action)) {
        reportFailure(ctx, input, "invalid_action", new Error("Action not in audit catalog"));
        return;
      }

      const db = await getDatabase();
      const repository = new ScopedRepository<AuditEntry>(
        db.collection<AuditEntry>(AUDIT_COLLECTION),
        ctx.user.orgId, // la organización sale siempre del token, nunca de quien registra
      );

      // Se copian los campos uno a uno (sin `...input`) para que un dato de más, como un
      // `orgId` ajeno, no llegue al documento.
      await repository.insert({
        userId: ctx.user.userId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        correlationId: ctx.correlationId,
        createdAt: new Date(),
        ...(input.details !== undefined && { details: input.details }),
      });
    } catch (error) {
      reportFailure(ctx, input, "write_error", error);
    }
  };
}

/** Deja constancia de un registro perdido en el log y en la métrica, sin lanzar nunca. */
function reportFailure(
  ctx: AuditContext,
  input: AuditInput<string>,
  reason: AuditFailureReason,
  error: unknown,
): void {
  try {
    metrics.auditFailures.inc({ reason });
    ctx.log.error(
      {
        err: error,
        reason,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
      },
      "Audit record not saved",
    );
  } catch {
    // Avisar del fallo es secundario: si también falla, no se hace nada más.
  }
}

/** Registra una acción importante en el registro de auditoría de la organización del token. */
export const recordAudit = createAuditRecorder(AUDIT_ACTIONS);

/**
 * Consulta el registro de auditoría de la organización del token (RNF-16): del más reciente
 * al más antiguo, paginado y con los filtros recibidos, que se combinan con «y». Solo se
 * añaden al filtro los campos presentes; el rango de fechas es inclusivo en ambos extremos.
 *
 * Crea el índice de la auditoría si hace falta. Si no se puede, la consulta sigue: sería
 * más lenta, pero un fallo al crear el índice no debe impedir consultar.
 */
export async function listAudit(
  ctx: AuditContext,
  query: AuditQuery,
  getDatabase: () => Promise<Db> = getDb,
): Promise<Page<AuditEntry>> {
  const db = await getDatabase();
  try {
    await ensureAuditIndexes(db);
  } catch (error) {
    ctx.log.error({ err: error }, "Audit index not created");
  }

  const { userId, action, entityType, entityId, from, to, limit, offset } = query;
  const filter: Filter<AuditEntry> = {
    ...(userId !== undefined && { userId }),
    ...(action !== undefined && { action }),
    ...(entityType !== undefined && { entityType }),
    ...(entityId !== undefined && { entityId }),
    ...((from !== undefined || to !== undefined) && {
      createdAt: {
        ...(from !== undefined && { $gte: from }),
        ...(to !== undefined && { $lte: to }),
      },
    }),
  };

  const repository = new ScopedRepository<AuditEntry>(
    db.collection<AuditEntry>(AUDIT_COLLECTION),
    ctx.user.orgId, // la organización sale siempre del token, nunca de la consulta
  );
  return repository.list({ limit, offset }, filter, { createdAt: -1, _id: -1 });
}
