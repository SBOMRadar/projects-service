import {
  SignJWT,
  errors,
  exportJWK,
  generateKeyPair,
  jwtVerify,
  type CryptoKey,
  type JWK,
} from "jose";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetCircuits } from "@/infrastructure/http/circuit-breaker";
import { ServiceUnavailableError } from "./errors";
import { resetIdentityKeys, resolveIdentityKey } from "./identity-keys";

const URL = "http://identity.test/.well-known/jwks.json";
const SECOND = 1000;
const MINUTE = 60 * SECOND;

interface TestKey {
  kid: string;
  privateKey: CryptoKey;
  jwk: JWK;
}

let first: TestKey;
let second: TestKey;
const savedUrl = process.env.IDENTITY_JWKS_URL;
const fetchMock = vi.fn<typeof fetch>();

async function createKey(kid: string): Promise<TestKey> {
  const pair = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(pair.publicKey)), kid, alg: "RS256" };
  return { kid, privateKey: pair.privateKey, jwk };
}

/** A partir de ahora Identidad publica estas claves. */
function publish(...keys: TestKey[]) {
  fetchMock.mockImplementation(async () => Response.json({ keys: keys.map((key) => key.jwk) }));
}

function identityDown() {
  fetchMock.mockRejectedValue(new TypeError("fetch failed"));
}

async function verify(key: TestKey, header: { kid?: string } = { kid: key.kid }) {
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "RS256", ...header })
    .sign(key.privateKey);
  return jwtVerify(token, resolveIdentityKey, { algorithms: ["RS256"] });
}

const later = (ms: number) => vi.advanceTimersByTime(ms);

beforeAll(async () => {
  first = await createKey("key-1");
  second = await createKey("key-2");
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  process.env.IDENTITY_JWKS_URL = URL;
  resetIdentityKeys();
  resetCircuits();
  publish(first);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  if (savedUrl === undefined) delete process.env.IDENTITY_JWKS_URL;
  else process.env.IDENTITY_JWKS_URL = savedUrl;
});

describe("caché de claves", () => {
  it("pide las claves una vez y las reutiliza", async () => {
    await verify(first);
    later(9 * MINUTE);
    await verify(first);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(URL);
  });

  it("comparte la llamada entre peticiones simultáneas", async () => {
    await Promise.all([verify(first), verify(first), verify(first)]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("acepta una clave rotada sin reiniciar", async () => {
    await verify(first);
    publish(first, second);
    later(30 * SECOND);

    await expect(verify(second)).resolves.toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("deja de aceptar una clave retirada a los 10 minutos", async () => {
    await verify(first);
    publish(second);
    later(10 * MINUTE);

    await expect(verify(first)).rejects.toBeInstanceOf(errors.JWKSNoMatchingKey);
  });

  it("rechaza un kid que Identidad no publica", async () => {
    await expect(verify(second)).rejects.toBeInstanceOf(errors.JWKSNoMatchingKey);
  });

  it("rechaza un token sin kid sin llamar a Identidad", async () => {
    await expect(verify(first, {})).rejects.toBeInstanceOf(errors.JWKSNoMatchingKey);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("no repite la llamada antes de 30 segundos", async () => {
    await verify(first);
    later(29 * SECOND);

    await expect(verify(second)).rejects.toBeInstanceOf(errors.JWKSNoMatchingKey);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("Identidad caída", () => {
  it("sigue aceptando las claves en caché por mucho tiempo que pase", async () => {
    await verify(first);
    identityDown();
    later(48 * 60 * MINUTE);

    await expect(verify(first)).resolves.toBeDefined();
  });

  it("responde 503 sin la clave, también dentro del intervalo mínimo", async () => {
    identityDown();

    await expect(verify(first)).rejects.toBeInstanceOf(ServiceUnavailableError);
    later(29 * SECOND);
    await expect(verify(first)).rejects.toBeInstanceOf(ServiceUnavailableError);
    // El intento y su reintento, de una sola petición de claves.
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("se recupera sin reiniciar", async () => {
    identityDown();
    await verify(first).catch(() => undefined);
    publish(first);
    later(30 * SECOND);

    await expect(verify(first)).resolves.toBeDefined();
  });

  it.each([
    ["un error HTTP", () => new Response("boom", { status: 500 })],
    ["un cuerpo que no es JSON", () => new Response("<html>")],
    ["un JSON que no es un JWKS", () => Response.json({ error: "x" })],
  ])("trata %s como una caída y conserva las claves", async (_name, response) => {
    await verify(first);
    fetchMock.mockImplementation(async () => response());
    later(10 * MINUTE);

    await expect(verify(first)).resolves.toBeDefined();
    await expect(verify(second)).rejects.toBeInstanceOf(ServiceUnavailableError);
  });

  it("espera 2 segundos por intento y reintenta una vez", async () => {
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockImplementation(() => AbortSignal.abort(new Error("timeout")));
    fetchMock.mockImplementation((_url, init) => Promise.reject(init?.signal?.reason));

    await expect(verify(first)).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(timeout.mock.calls).toEqual([[2000], [2000]]);
  });

  it("no falla si el reintento responde bien", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));

    await expect(verify(first)).resolves.toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("no sigue redirecciones", async () => {
    await verify(first);

    expect(fetchMock.mock.calls[0]?.[1]?.redirect).toBe("error");
  });
});

it("sin IDENTITY_JWKS_URL es un fallo de configuración, no un 503", async () => {
  delete process.env.IDENTITY_JWKS_URL;

  await expect(verify(first)).rejects.toThrow("IDENTITY_JWKS_URL");
});
