import { exportSPKI, generateKeyPair, importJWK, type CryptoKey } from "jose";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TEST_CLAIMS, createTestIdentity } from "../../tests/helpers/identity";
import { ServiceUnavailableError, UnauthenticatedError } from "./errors";
import { ROLES, verifyAccessToken } from "./jwt";

const savedEnv = { ...process.env };
const now = () => Math.floor(Date.now() / 1000);

let identity: Awaited<ReturnType<typeof createTestIdentity>>;

beforeAll(async () => {
  identity = await createTestIdentity();
});

beforeEach(() => {
  identity.install();
});

afterAll(() => {
  vi.unstubAllGlobals();
  process.env = savedEnv;
});

async function expectUnauthenticated(token: string) {
  const error = await verifyAccessToken(token).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(UnauthenticatedError);
  expect((error as UnauthenticatedError).message).toBe("Invalid or expired token.");
  expect((error as UnauthenticatedError).cause).toBeDefined();
}

describe("verifyAccessToken", () => {
  it.each(ROLES)("devuelve el usuario de un token válido con rol %s", async (role) => {
    const token = await identity.sign({ ...TEST_CLAIMS, org_role: role });

    expect(await verifyAccessToken(token)).toEqual({ userId: "user-1", orgId: "org-1", role });
  });

  it("rechaza un token caducado", async () => {
    await expectUnauthenticated(await identity.sign(TEST_CLAIMS, { exp: now() - 60 }));
  });

  it("rechaza un token sin fecha de caducidad", async () => {
    await expectUnauthenticated(await identity.sign(TEST_CLAIMS, { exp: null }));
  });

  it("rechaza un token firmado con otra clave", async () => {
    const other = await generateKeyPair("RS256");
    await expectUnauthenticated(await identity.sign(TEST_CLAIMS, { key: other.privateKey }));
  });

  it("rechaza un token mal formado", async () => {
    await expectUnauthenticated("not-a-jwt");
  });

  it("rechaza un token sin firma (alg: none)", async () => {
    const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const token = `${b64({ alg: "none", typ: "JWT" })}.${b64({ ...TEST_CLAIMS, exp: now() + 3600 })}.`;

    await expectUnauthenticated(token);
  });

  it("rechaza la confusión de algoritmo (HS256 firmado con la clave pública)", async () => {
    const publicKey = (await importJWK(identity.jwk, "RS256", { extractable: true })) as CryptoKey;
    const key = new TextEncoder().encode(await exportSPKI(publicKey));

    await expectUnauthenticated(await identity.sign(TEST_CLAIMS, { key, alg: "HS256" }));
  });

  it("rechaza otro algoritmo aunque la firma sea correcta", async () => {
    const other = await generateKeyPair("ES256");
    await expectUnauthenticated(
      await identity.sign(TEST_CLAIMS, { key: other.privateKey, alg: "ES256" }),
    );
  });

  it.each([
    ["sin kid", { kid: null }],
    ["con un kid que Identidad no publica", { kid: "otra" }],
    ["sin iss", { iss: null }],
    ["con otro iss", { iss: "http://impostor.test" }],
    ["sin aud", { aud: null }],
    ["dirigido a otro servicio", { aud: "identity-service" }],
  ])("rechaza un token %s", async (_name, options) => {
    await expectUnauthenticated(await identity.sign(TEST_CLAIMS, options));
  });

  it.each([
    ["sin sub", { org: "org-1", org_role: "OWNER" }],
    ["sin org", { sub: "user-1", org_role: "OWNER" }],
    ["con org_id en vez de org", { sub: "user-1", org_id: "org-1", org_role: "OWNER" }],
    ["sin rol", { sub: "user-1", org: "org-1" }],
    ["con un rol desconocido", { ...TEST_CLAIMS, org_role: "GUEST" }],
    ["con el rol en una lista", { ...TEST_CLAIMS, org_role: ["OWNER"] }],
  ])("rechaza un token %s", async (_name, claims) => {
    await expectUnauthenticated(await identity.sign(claims));
  });
});

describe("fallos que no son del token", () => {
  it("sin las claves de Identidad es un 503, no un 401", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });

    await expect(verifyAccessToken(await identity.sign())).rejects.toBeInstanceOf(
      ServiceUnavailableError,
    );
  });

  it.each(["IDENTITY_JWT_ISSUER", "IDENTITY_JWKS_URL"])(
    "sin %s: error normal, no un 401",
    async (name) => {
      delete process.env[name];

      const error = await verifyAccessToken(await identity.sign()).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(UnauthenticatedError);
      expect((error as Error).message).toContain(name);
    },
  );
});
