import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resetIdentityKeys } from "@/lib/identity-keys";
import { ROLES, verifyAccessToken } from "@/lib/jwt";
import {
  ISSUER,
  ORGANIZATIONS,
  ROLES as SIMULATED_ROLES,
  startIdentity,
} from "../scripts/identity-server.mjs";

const savedEnv = { ...process.env };
let identity: Awaited<ReturnType<typeof startIdentity>>;

beforeAll(async () => {
  identity = await startIdentity(0); // un puerto libre
  process.env.IDENTITY_JWT_ISSUER = ISSUER;
  process.env.IDENTITY_JWKS_URL = identity.jwksUrl;
  resetIdentityKeys();
});

afterAll(async () => {
  await identity.close();
  process.env = savedEnv;
});

describe("Identidad simulada (npm run identity)", () => {
  it("usa los mismos roles que la API", () => {
    expect(SIMULATED_ROLES).toEqual([...ROLES]);
  });

  it.each(ORGANIZATIONS.flatMap((org) => ROLES.map((role) => [org, role] as const)))(
    "la API acepta el token de %s con rol %s, pidiendo el JWKS por HTTP",
    async (org, role) => {
      const user = await verifyAccessToken(await identity.sign(org, role));

      expect(user).toMatchObject({ orgId: org, role });
    },
  );
});
