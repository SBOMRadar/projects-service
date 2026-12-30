import type { ClientSession, Filter } from "mongodb";
import { getDb } from "@/infrastructure/mongo";
import { createCloudEvent, type CloudEvent, type NewEvent } from "./envelope";

export const OUTBOX_COLLECTION = "outbox";

/**
 * Documento del outbox (RNF-10). `event` es exactamente lo que se publicará; el resto de campos
 * son internos y no salen del servicio.
 */
export interface OutboxEntry {
  /** El mismo que `event.id`. */
  _id: string;
  event: CloudEvent;
  createdAt: Date;
  /** Ausente mientras el evento está pendiente. */
  publishedAt?: Date;
}

/**
 * Registra un evento para publicarlo. Se llama dentro de `withTransaction`, junto con el cambio
 * que lo provoca: así se guardan los dos o ninguno. Lanza si la sesión no tiene una transacción
 * abierta, porque el evento podría guardarse sin el cambio, o al revés.
 */
export async function recordEvent(session: ClientSession, newEvent: NewEvent): Promise<void> {
  if (!session.inTransaction()) {
    throw new Error("recordEvent must be called inside a transaction");
  }

  const createdAt = new Date();
  const event = createCloudEvent(newEvent, createdAt);
  const db = await getDb();
  await db
    .collection<OutboxEntry>(OUTBOX_COLLECTION)
    .insertOne({ _id: event.id, event, createdAt }, { session });
}

/** Los pendientes. `null` encuentra también los documentos sin el campo y aprovecha el índice. */
export const PENDING = { publishedAt: null } as unknown as Filter<OutboxEntry>;

export async function countPendingEvents(): Promise<number> {
  return (await getDb()).collection<OutboxEntry>(OUTBOX_COLLECTION).countDocuments(PENDING);
}
