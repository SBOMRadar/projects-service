import type { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeMongo, getDb } from "@/infrastructure/mongo";
import { ScopedRepository } from "@/infrastructure/scoped-repository";
import { createTestIdentity } from "../../../../../tests/helpers/identity";
import { AUDIT_COLLECTION, type AuditEntry } from "@/services/audit";
import { DELETE, GET, PATCH, POST, PUT } from "./route";
import { startMongo } from "@/infrastructure/testing/mongo";

const savedEnv = { ...process.env };
let server: MongoMemoryServer;
let identity: Awaited<ReturnType<typeof createTestIdentity>>;

async function tokenFor(orgId: string, role = "OWNER") {
  return identity.sign({ sub: `user-of-${orgId}`, org: orgId, org_role: role });
}

async function ask(query = "", org?: string, role?: string) {
  const headers: Record<string, string> = {};
  if (org) headers.Authorization = `Bearer ${await tokenFor(org, role)}`;
  return GET(new Request(`http://localhost/api/v1/audit-log${query}`, { headers }));
}

async function seed(orgId: string, entityId: string, createdAt: string, userId = "user-1") {
  const repository = new ScopedRepository<AuditEntry>(
    (await getDb()).collection<AuditEntry>(AUDIT_COLLECTION),
    orgId,
  );
  await repository.insert({
    userId,
    action: "repository.linked",
    entityType: "repository",
    entityId,
    correlationId: "corr",
    createdAt: new Date(createdAt),
  });
}

beforeAll(async () => {
  server = await startMongo();
  identity = await createTestIdentity();
  identity.install();
  process.env.MONGODB_URI = server.getUri();
  process.env.MONGODB_DB = "audit-route";
  process.env.MONGODB_TIMEOUT_MS = "500";
}, 60_000);

afterAll(async () => {
  await closeMongo();
  await server.stop();
  vi.unstubAllGlobals();
  process.env = savedEnv;
});

beforeEach(async () => {
  await (await getDb()).collection(AUDIT_COLLECTION).deleteMany({});
  await seed("org-a", "r1", "2026-12-01T10:00:00Z");
  await seed("org-a", "r2", "2026-12-02T10:00:00Z", "user-2");
  await seed("org-b", "r9", "2026-12-03T10:00:00Z", "user-9");
});

describe("GET /api/v1/audit-log", () => {
  it("200 con los registros de la propia organización, del más reciente al más antiguo", async () => {
    const res = await ask("", "org-a");

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ total: 2, limit: 20, offset: 0 });
    expect(body.items.map((i: AuditEntry) => i.entityId)).toEqual(["r2", "r1"]);
    expect(body.items[0]).toMatchObject({
      orgId: "org-a",
      userId: "user-2",
      action: "repository.linked",
      entityType: "repository",
      correlationId: "corr",
      createdAt: "2026-12-02T10:00:00.000Z",
    });
  });

  it("aplica los filtros y la paginación de la consulta", async () => {
    const filtered = await (await ask("?userId=user-2", "org-a")).json();
    const paged = await (await ask("?limit=1&offset=1", "org-a")).json();

    expect(filtered.items.map((i: AuditEntry) => i.entityId)).toEqual(["r2"]);
    expect(paged).toMatchObject({ total: 2, limit: 1, offset: 1 });
    expect(paged.items.map((i: AuditEntry) => i.entityId)).toEqual(["r1"]);
  });

  it("ignora una organización indicada en la consulta", async () => {
    const body = await (await ask("?orgId=org-b", "org-a")).json();

    expect(body.items.every((i: AuditEntry) => i.orgId === "org-a")).toBe(true);
    expect(body.total).toBe(2);
  });

  it("un usuario de otra organización no ve los registros de la A", async () => {
    const body = await (await ask("?entityId=r1", "org-b")).json();

    expect(body).toMatchObject({ items: [], total: 0 });
  });

  it.each(["OWNER", "ADMIN", "COMPLIANCE_OFFICER"])("200 con el rol %s", async (role) => {
    const res = await ask("", "org-a", role);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ total: 2 });
  });

  it.each(["DEVELOPER", "VIEWER"])("403 sin ningún registro con el rol %s", async (role) => {
    const res = await ask("", "org-a", role);

    expect(res.status).toBe(403);
    expect(res.headers.get("Content-Type")).toBe("application/problem+json");
    expect(await res.json()).not.toHaveProperty("items");
  });

  it("401 sin token", async () => {
    const res = await ask("");

    expect(res.status).toBe(401);
    expect(res.headers.get("Content-Type")).toBe("application/problem+json");
  });

  it.each([
    ["una fecha sin zona horaria", "?from=2026-12-01T00:00:00", "from"],
    ["un rango invertido", "?from=2026-12-31T00:00:00Z&to=2026-12-01T00:00:00Z", "from"],
    ["un tamaño de página 0", "?limit=0", "limit"],
    ["un tamaño de página 101", "?limit=101", "limit"],
    ["un desplazamiento negativo", "?offset=-1", "offset"],
  ])("400 problem+json con %s", async (_name, query, field) => {
    const res = await ask(query, "org-a");

    expect(res.status).toBe(400);
    expect(res.headers.get("Content-Type")).toBe("application/problem+json");
    const body = await res.json();
    expect(body.errors.map((e: { field: string }) => e.field)).toEqual([field]);
  });

  it("405 problem+json a los métodos que no implementa, con Allow", async () => {
    const headers = { Authorization: `Bearer ${await tokenFor("org-a")}` };
    const methods = { POST, PUT, PATCH, DELETE };

    for (const [method, handler] of Object.entries(methods)) {
      const res = await handler(
        new Request("http://localhost/api/v1/audit-log", { method, headers }),
      );

      expect(res.status).toBe(405);
      expect(res.headers.get("Content-Type")).toBe("application/problem+json");
      expect(res.headers.get("Allow")).toContain("GET");
    }
  });
});
