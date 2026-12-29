import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Datos de la petición en curso para el código que no recibe su contexto (RNF-14): por
 * ejemplo, el cliente HTTP al escribir en el log. `AsyncLocalStorage` los mantiene a través de
 * las esperas sin mezclar peticiones simultáneas. Vive en `globalThis` para que haya uno solo
 * aunque Next.js cargue el módulo más de una vez.
 */
const KEY = Symbol.for("projects-service.requestContext");
const globalWithContext = globalThis as typeof globalThis & {
  [KEY]?: AsyncLocalStorage<{ correlationId: string }>;
};
const storage = (globalWithContext[KEY] ??= new AsyncLocalStorage());

export function runWithCorrelationId<T>(correlationId: string, operation: () => T): T {
  return storage.run({ correlationId }, operation);
}

/** `undefined` fuera de una petición. */
export function currentCorrelationId(): string | undefined {
  return storage.getStore()?.correlationId;
}
