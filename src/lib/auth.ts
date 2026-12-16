import { UnauthenticatedError } from "./errors";
import { verifyAccessToken, type AuthUser } from "./jwt";

const BEARER = /^Bearer\s+(\S+)\s*$/i;

/**
 * Autentica una petición a partir de `Authorization: Bearer <jwt>`.
 * Sin cabecera, o con otro esquema, responde 401; un token inválido lo decide
 * `verifyAccessToken`.
 */
export async function authenticate(request: Request): Promise<AuthUser> {
  const header = request.headers.get("Authorization");
  const match = header ? BEARER.exec(header) : null;
  if (!match) throw new UnauthenticatedError();
  return verifyAccessToken(match[1]);
}
