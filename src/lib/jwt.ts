import { importSPKI, jwtVerify, type CryptoKey, type JWTPayload } from "jose";
import { requireEnv } from "./env";
import { UnauthenticatedError } from "./errors";

/** Usuario autenticado que se deduce del JWT de Identidad. */
export interface AuthUser {
  userId: string;
  orgId: string;
  roles: string[];
}

const INVALID_TOKEN = "Invalid or expired token.";

interface VerificationConfig {
  key: CryptoKey;
  algorithm: string;
}

let cachedConfig: Promise<VerificationConfig> | undefined;

async function loadConfig(): Promise<VerificationConfig> {
  // En una variable de entorno el PEM suele escribirse en una línea con `\n` literales.
  const pem = requireEnv("IDENTITY_JWT_PUBLIC_KEY").replace(/\\n/g, "\n");
  const algorithm = process.env.IDENTITY_JWT_ALGORITHM ?? "RS256";
  return { key: await importSPKI(pem, algorithm), algorithm };
}

/** La clave se carga la primera vez que se necesita y se reutiliza después. */
function getConfig(): Promise<VerificationConfig> {
  cachedConfig ??= loadConfig().catch((error: unknown) => {
    cachedConfig = undefined; // un fallo de configuración no se queda en caché
    throw error;
  });
  return cachedConfig;
}

/** Solo para los tests: fuerza a recargar la configuración del entorno. */
export function resetJwtConfig(): void {
  cachedConfig = undefined;
}

/**
 * Único punto que conoce el contrato del token con Identidad (provisional):
 * `sub` es el id del usuario, `org_id` el de su organización y `roles` la lista
 * de roles, que de momento se lee pero no se usa para autorizar.
 */
function claimsToUser(payload: JWTPayload): AuthUser {
  const { sub, org_id: orgId, roles } = payload;
  if (typeof sub !== "string" || sub === "") throw new Error("Missing sub claim");
  if (typeof orgId !== "string" || orgId === "") throw new Error("Missing org_id claim");

  return {
    userId: sub,
    orgId,
    roles:
      Array.isArray(roles) && roles.every((role) => typeof role === "string")
        ? (roles as string[])
        : [],
  };
}

/**
 * Valida un JWT de Identidad y devuelve el usuario. Cualquier fallo del token
 * (firma, algoritmo, caducidad, claims) lanza el mismo `UnauthenticatedError`
 * genérico, con el motivo real en `cause`. Un fallo de configuración del propio
 * servicio no es un 401: se propaga como error normal (acaba en un 500).
 */
export async function verifyAccessToken(token: string): Promise<AuthUser> {
  const { key, algorithm } = await getConfig();

  try {
    const { payload } = await jwtVerify(token, key, {
      algorithms: [algorithm],
      requiredClaims: ["exp"],
    });
    return claimsToUser(payload);
  } catch (error) {
    throw new UnauthenticatedError(INVALID_TOKEN, error);
  }
}
