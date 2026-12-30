import { MongoClient, type ClientSession, type Db } from "mongodb";
import { requireEnv } from "@/lib/env";

const DEFAULT_TIMEOUT_MS = 2000;

/**
 * Como las métricas, la conexión vive en `globalThis`: Next.js puede cargar este
 * módulo más de una vez y cada copia abriría su propio cliente.
 */
const KEY = Symbol.for("projects-service.mongo");
const globalWithMongo = globalThis as typeof globalThis & { [KEY]?: Promise<MongoClient> };

function timeoutMs(): number {
  const parsed = Number(process.env.MONGODB_TIMEOUT_MS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TIMEOUT_MS;
}

async function connect(): Promise<MongoClient> {
  const client = new MongoClient(requireEnv("MONGODB_URI"), {
    serverSelectionTimeoutMS: timeoutMs(),
  });
  await client.connect();
  return client;
}

/** El cliente se crea la primera vez que se necesita. Un fallo no se guarda en caché. */
function getClient(): Promise<MongoClient> {
  globalWithMongo[KEY] ??= connect().catch((error: unknown) => {
    globalWithMongo[KEY] = undefined;
    throw error;
  });
  return globalWithMongo[KEY];
}

export async function getDb(): Promise<Db> {
  const client = await getClient();
  return client.db(requireEnv("MONGODB_DB"));
}

/**
 * Ejecuta `operation` en una transacción: se guardan todas sus escrituras o, si lanza, ninguna.
 * Cada operación debe recibir la `session`; sin ella se ejecuta fuera de la transacción y no da
 * error. El driver puede repetir `operation` ante un fallo pasajero, así que no debe tener
 * efectos fuera de la base de datos. Requiere que MongoDB funcione como replica set.
 */
export async function withTransaction<T>(
  operation: (session: ClientSession) => Promise<T>,
): Promise<T> {
  const client = await getClient();
  return client.withSession((session) => session.withTransaction(operation));
}

/** Comprueba que MongoDB responde. Lanza si no lo hace dentro del tiempo de espera. */
export async function pingMongo(): Promise<void> {
  const db = await getDb();
  await db.command({ ping: 1 });
}

/** Cierra la conexión y olvida el cliente. Solo para los tests. */
export async function closeMongo(): Promise<void> {
  const pending = globalWithMongo[KEY];
  globalWithMongo[KEY] = undefined;
  if (pending) await (await pending.catch(() => undefined))?.close();
}
