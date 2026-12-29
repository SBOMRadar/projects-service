import { errors, jwtVerify, type JWTPayload } from "jose";
import { z } from "zod";
import { requireEnv } from "./env";
import { UnauthenticatedError } from "./errors";
import { resolveIdentityKey } from "./identity-keys";

/** Roles de Identidad. Qué puede hacer cada uno: docs/contratos/identidad.md. */
export const ROLES = ["OWNER", "ADMIN", "COMPLIANCE_OFFICER", "DEVELOPER", "VIEWER"] as const;
export type Role = (typeof ROLES)[number];

/** Usuario autenticado que se deduce del JWT de Identidad. */
export interface AuthUser {
  userId: string;
  orgId: string;
  role: Role;
}

const INVALID_TOKEN = "Invalid or expired token.";
/** Audiencia de los tokens de usuario, acordada entre todos los microservicios. */
const AUDIENCE = "sbom-radar";

/** Claims propios del contrato; `iss`, `aud` y `exp` los comprueba `jwtVerify`. */
const claimsSchema = z.object({
  sub: z.string().min(1),
  org: z.string().min(1),
  org_role: z.enum(ROLES),
});

function claimsToUser(payload: JWTPayload): AuthUser {
  const claims = claimsSchema.safeParse(payload);
  if (!claims.success) throw new UnauthenticatedError(INVALID_TOKEN, claims.error);
  return { userId: claims.data.sub, orgId: claims.data.org, role: claims.data.org_role };
}

/**
 * Valida un JWT de usuario de Identidad y devuelve el usuario (RNF-01). Junto con
 * las claves de `identity-keys`, es el único punto que conoce el contrato del token.
 *
 * Cualquier fallo del token lanza el mismo `UnauthenticatedError` genérico, con el
 * motivo real en `cause`. Lo demás no es culpa del token y se propaga tal cual: sin
 * las claves de Identidad es un 503, y un fallo de configuración acaba en un 500.
 */
export async function verifyAccessToken(token: string): Promise<AuthUser> {
  const issuer = requireEnv("IDENTITY_JWT_ISSUER");

  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(token, resolveIdentityKey, {
      algorithms: ["RS256"],
      issuer,
      audience: AUDIENCE,
      requiredClaims: ["exp"],
    }));
  } catch (error) {
    if (error instanceof errors.JOSEError) throw new UnauthenticatedError(INVALID_TOKEN, error);
    throw error;
  }
  return claimsToUser(payload);
}
