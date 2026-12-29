import { createLocalJWKSet, errors, type JSONWebKeySet, type JWTVerifyGetKey } from "jose";
import { createHttpClient } from "@/infrastructure/http/client";
import { requireEnv } from "./env";
import { ServiceUnavailableError } from "./errors";
import { logger } from "./logger";

/** Edad a partir de la cual se vuelven a pedir las claves: es lo que tarda en caer una retirada. */
const MAX_AGE_MS = 10 * 60 * 1000;
/** Espera mínima entre peticiones, para que los `kid` inventados no saturen a Identidad. */
const MIN_INTERVAL_MS = 30 * 1000;
/** Plazo y reintentos cortos: hay un usuario esperando a que se valide su token. */
const identity = createHttpClient("identity", { timeoutMs: 2000, retries: 1 });

interface KeySet {
  resolve: ReturnType<typeof createLocalJWKSet>;
  kids: Set<string>;
  fetchedAt: number;
}

let keySet: KeySet | undefined;
let lastAttemptAt: number | undefined;
let lastAttemptFailed = false;
let pending: Promise<void> | undefined;

/** Solo para los tests: olvida las claves y los intentos anteriores. */
export function resetIdentityKeys(): void {
  keySet = undefined;
  lastAttemptAt = undefined;
  lastAttemptFailed = false;
  pending = undefined;
}

async function fetchJwks(url: string): Promise<JSONWebKeySet> {
  const response = await identity.fetch(url, { redirect: "error" });
  if (response.status !== 200) throw new Error(`JWKS request returned ${response.status}`);
  return (await response.json()) as JSONWebKeySet;
}

/** Si falla, las claves anteriores se conservan. */
async function refresh(url: string): Promise<void> {
  lastAttemptAt = Date.now();
  try {
    const jwks = await fetchJwks(url);
    const resolve = createLocalJWKSet(jwks); // lanza si la respuesta no es un JWKS
    const kids = new Set(jwks.keys.flatMap((key) => (key.kid ? [key.kid] : [])));
    keySet = { resolve, kids, fetchedAt: Date.now() };
    lastAttemptFailed = false;
  } catch (error) {
    lastAttemptFailed = true;
    logger.warn({ err: error }, "Identity JWKS refresh failed");
  }
}

/** Las peticiones simultáneas comparten la llamada en curso. */
async function refreshIfAllowed(): Promise<void> {
  const url = requireEnv("IDENTITY_JWKS_URL");
  const allowed = lastAttemptAt === undefined || Date.now() - lastAttemptAt >= MIN_INTERVAL_MS;
  if (!pending && allowed) {
    pending = refresh(url).finally(() => {
      pending = undefined;
    });
  }
  await pending;
}

/**
 * Da a `jwtVerify` la clave pública del `kid` del token (RNF-09). Lanza
 * `JWKSNoMatchingKey` si Identidad no la publica, y `ServiceUnavailableError` si no
 * la tenemos y la última petición a Identidad falló.
 */
export const resolveIdentityKey: JWTVerifyGetKey = async (header, token) => {
  const { kid } = header;
  if (!kid) throw new errors.JWKSNoMatchingKey();

  const stale = !keySet || Date.now() - keySet.fetchedAt >= MAX_AGE_MS;
  if (stale || !keySet?.kids.has(kid)) await refreshIfAllowed();

  if (keySet?.kids.has(kid)) return keySet.resolve(header, token);
  if (lastAttemptFailed) throw new ServiceUnavailableError();
  throw new errors.JWKSNoMatchingKey();
};
