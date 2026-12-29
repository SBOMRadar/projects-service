// Arranca la Identidad simulada e imprime un token por rol y organización.
// Solo para desarrollo: `npm run identity`, con `npm run dev` en otra terminal.
import { ISSUER, ORGANIZATIONS, ROLES, startIdentity } from "./identity-server.mjs";

const identity = await startIdentity(8081);

for (const org of ORGANIZATIONS) {
  for (const role of ROLES) {
    console.log(`\n${org} · ${role}\n${await identity.sign(org, role)}`);
  }
}
console.log(`\nJWKS: ${identity.jwksUrl}\niss:  ${ISSUER}\nCtrl+C para parar.`);
