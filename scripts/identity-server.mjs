// Identidad simulada para desarrollo: publica un JWKS y firma tokens de usuario según
// docs/contratos/identidad.md. La arranca `identity.mjs` (`npm run identity`).
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { SignJWT, exportJWK, generateKeyPair } from "jose";

export const ISSUER = "http://localhost:8080";
export const ROLES = ["OWNER", "ADMIN", "COMPLIANCE_OFFICER", "DEVELOPER", "VIEWER"];
export const ORGANIZATIONS = ["org-a", "org-b"];
const LIFETIME = "8h";
const JWKS_PATH = "/.well-known/jwks.json";

/**
 * Las claves se generan en memoria en cada arranque, así que no hay ninguna clave privada
 * en disco. El `kid` también es nuevo: así el servicio vuelve a pedir las claves en vez de
 * dar por buenas las del arranque anterior.
 */
export async function startIdentity(port) {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const kid = randomUUID();
  const jwks = JSON.stringify({
    keys: [{ ...(await exportJWK(publicKey)), kid, alg: "RS256", use: "sig" }],
  });

  const server = createServer((request, response) => {
    if (request.url !== JWKS_PATH) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "Content-Type": "application/json" }).end(jwks);
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, resolve);
  });

  return {
    jwksUrl: `http://localhost:${server.address().port}${JWKS_PATH}`,
    sign: (org, role) =>
      new SignJWT({ org, org_role: role })
        .setProtectedHeader({ alg: "RS256", kid })
        .setSubject(`${role.toLowerCase()}@${org}`)
        .setIssuer(ISSUER)
        .setAudience("sbom-radar")
        .setIssuedAt()
        .setExpirationTime(LIFETIME)
        .sign(privateKey),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
