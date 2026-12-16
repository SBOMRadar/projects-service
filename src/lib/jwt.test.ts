import { SignJWT, exportSPKI, generateKeyPair, type CryptoKey, type JWTPayload } from "jose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { UnauthenticatedError } from "./errors";
import { resetJwtConfig, verifyAccessToken } from "./jwt";

const savedEnv = { ...process.env };
const now = () => Math.floor(Date.now() / 1000);

let privateKey: CryptoKey;
let publicPem: string;

async function sign(
  claims: JWTPayload,
  options: { key?: CryptoKey; alg?: string; exp?: number | null } = {},
) {
  const jwt = new SignJWT(claims).setProtectedHeader({ alg: options.alg ?? "RS256" });
  if (options.exp !== null) jwt.setExpirationTime(options.exp ?? now() + 3600);
  return jwt.sign(options.key ?? privateKey);
}

const valid = { sub: "user-1", org_id: "org-1", roles: ["admin"] };

beforeAll(async () => {
  const pair = await generateKeyPair("RS256", { extractable: true });
  privateKey = pair.privateKey;
  publicPem = await exportSPKI(pair.publicKey);
});

beforeEach(() => {
  process.env.IDENTITY_JWT_PUBLIC_KEY = publicPem;
  process.env.IDENTITY_JWT_ALGORITHM = "RS256";
  resetJwtConfig();
});

afterAll(() => {
  process.env = savedEnv;
});

async function expectUnauthenticated(token: string) {
  const error = await verifyAccessToken(token).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(UnauthenticatedError);
  expect((error as UnauthenticatedError).message).toBe("Invalid or expired token.");
  expect((error as UnauthenticatedError).cause).toBeDefined();
}

describe("verifyAccessToken", () => {
  it("devuelve el usuario de un token válido", async () => {
    expect(await verifyAccessToken(await sign(valid))).toEqual({
      userId: "user-1",
      orgId: "org-1",
      roles: ["admin"],
    });
  });

  it("acepta la clave pública escrita en una línea con \\n literales", async () => {
    process.env.IDENTITY_JWT_PUBLIC_KEY = publicPem.trim().replace(/\n/g, "\\n");
    resetJwtConfig();

    expect((await verifyAccessToken(await sign(valid))).userId).toBe("user-1");
  });

  it("devuelve roles vacíos si faltan o no son una lista de textos", async () => {
    const without = await verifyAccessToken(await sign({ sub: "u", org_id: "o" }));
    const invalid = await verifyAccessToken(await sign({ sub: "u", org_id: "o", roles: [1, 2] }));

    expect(without.roles).toEqual([]);
    expect(invalid.roles).toEqual([]);
  });

  it("rechaza un token caducado", async () => {
    await expectUnauthenticated(await sign(valid, { exp: now() - 60 }));
  });

  it("rechaza un token sin fecha de caducidad", async () => {
    await expectUnauthenticated(await sign(valid, { exp: null }));
  });

  it("rechaza un token firmado con otra clave", async () => {
    const other = await generateKeyPair("RS256");
    await expectUnauthenticated(await sign(valid, { key: other.privateKey }));
  });

  it("rechaza un token mal formado", async () => {
    await expectUnauthenticated("not-a-jwt");
  });

  it("rechaza un token sin firma (alg: none)", async () => {
    const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const token = `${b64({ alg: "none", typ: "JWT" })}.${b64({ ...valid, exp: now() + 3600 })}.`;

    await expectUnauthenticated(token);
  });

  it("rechaza la confusión de algoritmo (HS256 firmado con la clave pública)", async () => {
    const secret = new TextEncoder().encode(publicPem);
    const token = await new SignJWT(valid)
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime(now() + 3600)
      .sign(secret);

    await expectUnauthenticated(token);
  });

  it("rechaza un token sin sub", async () => {
    await expectUnauthenticated(await sign({ org_id: "org-1" }));
  });

  it("rechaza un token sin org_id", async () => {
    await expectUnauthenticated(await sign({ sub: "user-1" }));
  });

  it("solo acepta el algoritmo configurado", async () => {
    const ec = await generateKeyPair("ES256", { extractable: true });
    process.env.IDENTITY_JWT_PUBLIC_KEY = await exportSPKI(ec.publicKey);
    process.env.IDENTITY_JWT_ALGORITHM = "ES256";
    resetJwtConfig();

    expect(
      (await verifyAccessToken(await sign(valid, { key: ec.privateKey, alg: "ES256" }))).userId,
    ).toBe("user-1");
    await expectUnauthenticated(await sign(valid)); // RS256 con la clave RSA anterior
  });
});

describe("configuración incorrecta del servicio", () => {
  it("falta la clave pública: error normal, no un 401", async () => {
    delete process.env.IDENTITY_JWT_PUBLIC_KEY;
    resetJwtConfig();

    const error = await verifyAccessToken(await sign(valid)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(UnauthenticatedError);
  });

  it("clave pública inválida: error normal, no un 401", async () => {
    process.env.IDENTITY_JWT_PUBLIC_KEY = "esto no es un PEM";
    resetJwtConfig();

    const error = await verifyAccessToken(await sign(valid)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(UnauthenticatedError);
  });

  it("un fallo de configuración no se queda en caché", async () => {
    delete process.env.IDENTITY_JWT_PUBLIC_KEY;
    await verifyAccessToken("x").catch(() => undefined);

    process.env.IDENTITY_JWT_PUBLIC_KEY = publicPem;
    expect((await verifyAccessToken(await sign(valid))).userId).toBe("user-1");
  });
});
