import { SignJWT, exportSPKI, generateKeyPair, type CryptoKey } from "jose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeMongo, getDb } from "@/infrastructure/mongo";
import { NotFoundError } from "@/lib/errors";
import { resetJwtConfig } from "@/lib/jwt";
import { routeHandlers } from "@/lib/route-handlers";
import { exampleRepository } from "../helpers/example-resource";

/**
 * Rutas de ejemplo (solo para los tests) que usan toda la base de la API a la vez:
 * `routeHandlers`, el JWT real, `ctx.user.orgId`, el repositorio acotado y MongoDB.
 * Es la plantilla que seguirán las rutas reales de las siguientes issues.
 */
const repo = async (orgId: string) => exampleRepository(await getDb(), orgId);

const collection = routeHandlers({
  GET: async (request, ctx) => {
    const query = new URL(request.url).searchParams;
    const page = await (
      await repo(ctx.user.orgId)
    ).list({
      limit: Number(query.get("limit") ?? 20),
      offset: Number(query.get("offset") ?? 0),
    });
    return Response.json(page);
  },
  POST: async (request, ctx) => {
    const body = (await request.json()) as { title: string };
    const doc = await (await repo(ctx.user.orgId)).insert(body);
    return Response.json(doc, { status: 201 });
  },
});

const item = routeHandlers({
  GET: async (_request, ctx) => {
    const doc = await (await repo(ctx.user.orgId)).findById(ctx.params.id as string);
    if (!doc) throw new NotFoundError();
    return Response.json(doc);
  },
  PUT: async (request, ctx) => {
    const changes = (await request.json()) as { title: string };
    const doc = await (await repo(ctx.user.orgId)).update(ctx.params.id as string, changes);
    if (!doc) throw new NotFoundError();
    return Response.json(doc);
  },
  DELETE: async (_request, ctx) => {
    if (!(await (await repo(ctx.user.orgId)).delete(ctx.params.id as string))) {
      throw new NotFoundError();
    }
    return new Response(null, { status: 204 });
  },
});

const savedEnv = { ...process.env };
let server: MongoMemoryServer;
let privateKey: CryptoKey;

async function tokenFor(orgId: string, sub = `user-of-${orgId}`) {
  return new SignJWT({ org_id: orgId })
    .setProtectedHeader({ alg: "RS256" })
    .setSubject(sub)
    .setExpirationTime("1h")
    .sign(privateKey);
}

async function call(
  handler: (req: Request, ctx?: { params: Promise<Record<string, string>> }) => Promise<Response>,
  method: string,
  path: string,
  { org, body, id }: { org?: string; body?: unknown; id?: string } = {},
) {
  const headers: Record<string, string> = {};
  if (org) headers.Authorization = `Bearer ${await tokenFor(org)}`;
  if (body) headers["Content-Type"] = "application/json";
  return handler(
    new Request(`http://localhost/api/v1/examples${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    }),
    id ? { params: Promise.resolve({ id }) } : undefined,
  );
}

async function createFor(org: string, title: string) {
  return (await (await call(collection.POST, "POST", "", { org, body: { title } })).json()) as {
    _id: string;
  };
}

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  const pair = await generateKeyPair("RS256", { extractable: true });
  privateKey = pair.privateKey;
  process.env.IDENTITY_JWT_PUBLIC_KEY = await exportSPKI(pair.publicKey);
  process.env.IDENTITY_JWT_ALGORITHM = "RS256";
  process.env.MONGODB_URI = server.getUri();
  process.env.MONGODB_DB = "e2e";
  process.env.MONGODB_TIMEOUT_MS = "500";
  resetJwtConfig();
}, 60_000);

afterAll(async () => {
  await closeMongo();
  await server.stop();
  process.env = savedEnv;
});

beforeEach(async () => {
  await (await getDb()).collection("examples").deleteMany({});
});

describe("RNF-02 Aislamiento entre organizaciones (de extremo a extremo)", () => {
  it("recurso de la propia organización: 200", async () => {
    const { _id } = await createFor("org-a", "mío");

    const res = await call(item.GET, "GET", `/${_id}`, { org: "org-a", id: _id });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ _id, title: "mío", orgId: "org-a" });
  });

  it("recurso de otra organización: 404, igual que uno que no existe", async () => {
    const { _id } = await createFor("org-a", "de A");

    const foreign = await call(item.GET, "GET", `/${_id}`, { org: "org-b", id: _id });
    const missing = await call(item.GET, "GET", "/no-existe", { org: "org-b", id: "no-existe" });
    const foreignBody = await foreign.json();
    const missingBody = await missing.json();

    expect(foreign.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(foreign.headers.get("Content-Type")).toBe("application/problem+json");
    expect({ ...foreignBody, instance: "", correlationId: "" }).toEqual({
      ...missingBody,
      instance: "",
      correlationId: "",
    });
  });

  it("listado acotado a la organización del token", async () => {
    await createFor("org-a", "a1");
    await createFor("org-a", "a2");
    await createFor("org-b", "b1");

    const res = await call(collection.GET, "GET", "", { org: "org-a" });
    const page = (await res.json()) as { items: { title: string }[]; total: number };

    expect(res.status).toBe(200);
    expect(page.items.map((d) => d.title).sort()).toEqual(["a1", "a2"]);
    expect(page.total).toBe(2);
  });

  it("una organización indicada en la query o en el cuerpo se ignora", async () => {
    await createFor("org-b", "de B");

    const list = await call(collection.GET, "GET", "?orgId=org-b", { org: "org-a" });
    const created = await call(collection.POST, "POST", "?orgId=org-b", {
      org: "org-a",
      body: { title: "intento", orgId: "org-b" },
    });

    expect(((await list.json()) as { total: number }).total).toBe(0);
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ orgId: "org-a" });
  });

  it("no se puede modificar ni borrar un recurso de otra organización", async () => {
    const { _id } = await createFor("org-a", "de A");

    const put = await call(item.PUT, "PUT", `/${_id}`, {
      org: "org-b",
      id: _id,
      body: { title: "hackeado" },
    });
    const del = await call(item.DELETE, "DELETE", `/${_id}`, { org: "org-b", id: _id });
    const intact = await call(item.GET, "GET", `/${_id}`, { org: "org-a", id: _id });

    expect(put.status).toBe(404);
    expect(del.status).toBe(404);
    expect(await intact.json()).toMatchObject({ title: "de A" });
  });

  it("la propia organización sí puede modificar y borrar", async () => {
    const { _id } = await createFor("org-a", "viejo");

    const put = await call(item.PUT, "PUT", `/${_id}`, {
      org: "org-a",
      id: _id,
      body: { title: "nuevo" },
    });
    const del = await call(item.DELETE, "DELETE", `/${_id}`, { org: "org-a", id: _id });

    expect(await put.json()).toMatchObject({ title: "nuevo" });
    expect(del.status).toBe(204);
  });

  it("sin token, 401 aunque el recurso exista", async () => {
    const { _id } = await createFor("org-a", "de A");

    const res = await call(item.GET, "GET", `/${_id}`, { id: _id });

    expect(res.status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toBe("Bearer");
  });
});
