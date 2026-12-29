import { SignJWT, exportJWK, generateKeyPair, type CryptoKey, type JWTPayload } from "jose";
import { vi } from "vitest";
import { resetIdentityKeys } from "@/lib/identity-keys";

/**
 * Identidad simulada para los tests: el contrato del token de prueba vive aquí.
 * Publica un JWKS sustituyendo `fetch` y firma tokens con esa clave.
 */
export const TEST_ISSUER = "http://identity.test";
export const TEST_JWKS_URL = `${TEST_ISSUER}/.well-known/jwks.json`;
export const TEST_KID = "test-key";

export const TEST_CLAIMS = { sub: "user-1", org: "org-1", org_role: "OWNER" };

export interface SignOptions {
  key?: CryptoKey | Uint8Array;
  alg?: string;
  kid?: string | null;
  iss?: string | null;
  aud?: string | null;
  /** Segundos desde 1970; `null` para no incluirlo. */
  exp?: number | null;
}

export async function createTestIdentity() {
  const pair = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: TEST_KID, alg: "RS256" };

  /** Deja el entorno y `fetch` apuntando a esta identidad, sin claves en caché. */
  function install(): void {
    process.env.IDENTITY_JWT_ISSUER = TEST_ISSUER;
    process.env.IDENTITY_JWKS_URL = TEST_JWKS_URL;
    vi.stubGlobal("fetch", async () => Response.json({ keys: [jwk] }));
    resetIdentityKeys();
  }

  /** Firma un token válido; cada opción permite estropear una parte. */
  function sign(claims: JWTPayload = TEST_CLAIMS, options: SignOptions = {}): Promise<string> {
    const { key = pair.privateKey, alg = "RS256", kid = TEST_KID } = options;
    const { iss = TEST_ISSUER, aud = "sbom-radar" } = options;
    const exp = options.exp === undefined ? Math.floor(Date.now() / 1000) + 3600 : options.exp;

    const jwt = new SignJWT(claims).setProtectedHeader(kid === null ? { alg } : { alg, kid });
    if (iss !== null) jwt.setIssuer(iss);
    if (aud !== null) jwt.setAudience(aud);
    if (exp !== null) jwt.setExpirationTime(exp);
    return jwt.sign(key);
  }

  return { install, sign, jwk };
}
