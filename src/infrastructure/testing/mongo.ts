import { MongoMemoryReplSet, MongoMemoryServer } from "mongodb-memory-server";

/**
 * Tiempo que se da a `mongod` para arrancar. Los 10 s por defecto no bastan cuando varios
 * archivos arrancan a la vez MongoDB y contenedores de Docker.
 */
const LAUNCH_TIMEOUT_MS = 60_000;

/** MongoDB suelta en memoria para los tests de un archivo, que debe pararla al acabar. */
export function startMongo(): Promise<MongoMemoryServer> {
  return MongoMemoryServer.create({ instance: { launchTimeout: LAUNCH_TIMEOUT_MS } });
}

/** Como `startMongo`, pero en replica set de un nodo: necesario para usar transacciones. */
export function startMongoReplSet(): Promise<MongoMemoryReplSet> {
  return MongoMemoryReplSet.create({
    replSet: { count: 1 },
    instanceOpts: [{ launchTimeout: LAUNCH_TIMEOUT_MS }],
  });
}
