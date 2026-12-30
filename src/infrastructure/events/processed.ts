import type { ClientSession, Collection } from "mongodb";
import { getDb, withTransaction } from "@/infrastructure/mongo";

/** Marcas de los eventos ya procesados. */
export const PROCESSED_COLLECTION = "processed_events";

/** Las marcas se borran solas pasado un día. */
const PROCESSED_TTL_SECONDS = 24 * 60 * 60;

/** Un evento se identifica por `source` + `id`: el `id` solo es único dentro de su `source`. */
interface ProcessedEvent {
  _id: { source: string; id: string };
  processedAt: Date;
}

let indexReady = false;

async function collection(): Promise<Collection<ProcessedEvent>> {
  const processed = (await getDb()).collection<ProcessedEvent>(PROCESSED_COLLECTION);
  if (!indexReady) {
    await processed.createIndex({ processedAt: 1 }, { expireAfterSeconds: PROCESSED_TTL_SECONDS });
    indexReady = true;
  }
  return processed;
}

/**
 * Ejecuta `effects` solo si el evento no se ha procesado ya (RNF-10). La marca y los efectos se
 * guardan en la misma transacción: si algo falla no queda ninguno de los dos.
 * Devuelve `false` si el evento estaba repetido.
 */
export async function processOnce(
  { source, id }: { source: string; id: string },
  effects: (session: ClientSession) => Promise<void>,
): Promise<boolean> {
  const processed = await collection();
  return withTransaction(async (session) => {
    // Si otra copia lo está procesando a la vez, hay conflicto de escritura y la transacción
    // se repite; al repetirse ya encuentra la marca.
    const { upsertedCount } = await processed.updateOne(
      { _id: { source, id } },
      { $setOnInsert: { processedAt: new Date() } },
      { upsert: true, session },
    );
    if (upsertedCount === 0) return false;
    await effects(session);
    return true;
  });
}
