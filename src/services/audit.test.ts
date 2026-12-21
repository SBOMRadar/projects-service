import { MongoMemoryServer } from "mongodb-memory-server";
import { MongoClient, type Db } from "mongodb";
import pino from "pino";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ScopedRepository } from "@/infrastructure/scoped-repository";
import { AUDIT_COLLECTION, createAuditRecorder, type AuditContext, type AuditEntry } from "./audit";

let server: MongoMemoryServer;
let client: MongoClient;
let db: Db;

// Catálogo de prueba: el real está vacío hasta que otras issues añadan acciones.
const record = createAuditRecorder(["repository.linked", "repository.unlinked"], async () => db);

const ctxOf = (orgId: string, userId = "user-1", correlationId = "corr-1"): AuditContext => ({
  user: { userId, orgId, roles: [] },
  correlationId,
  log: pino({ level: "silent" }),
});

const auditOf = (orgId: string) =>
  new ScopedRepository<AuditEntry>(db.collection<AuditEntry>(AUDIT_COLLECTION), orgId);

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  client = await MongoClient.connect(server.getUri());
  db = client.db("audit");
}, 60_000);

afterAll(async () => {
  await client.close();
  await server.stop();
});

beforeEach(async () => {
  await db.collection(AUDIT_COLLECTION).deleteMany({});
});

describe("recordAudit: registro", () => {
  it("guarda quién, organización, acción, entidad, fecha y correlación", async () => {
    const before = Date.now();
    await record(ctxOf("org-a", "user-7", "corr-42"), {
      action: "repository.linked",
      entityType: "repository",
      entityId: "repo-1",
    });

    const { items } = await auditOf("org-a").list({ limit: 10, offset: 0 });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      userId: "user-7",
      orgId: "org-a",
      action: "repository.linked",
      entityType: "repository",
      entityId: "repo-1",
      correlationId: "corr-42",
    });
    expect(items[0]._id).toMatch(/^[0-9a-f-]{36}$/);
    expect(items[0].createdAt).toBeInstanceOf(Date);
    expect(items[0].createdAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(items[0].createdAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("guarda el registro sin detalles", async () => {
    await record(ctxOf("org-a"), {
      action: "repository.unlinked",
      entityType: "repository",
      entityId: "repo-1",
    });

    const { items } = await auditOf("org-a").list({ limit: 10, offset: 0 });
    expect(items).toHaveLength(1);
    expect(items[0]).not.toHaveProperty("details");
  });

  it("guarda los detalles junto con el resto de campos", async () => {
    await record(ctxOf("org-a"), {
      action: "repository.linked",
      entityType: "repository",
      entityId: "repo-1",
      details: { provider: "github" },
    });

    const { items } = await auditOf("org-a").list({ limit: 10, offset: 0 });
    expect(items[0]).toMatchObject({
      action: "repository.linked",
      details: { provider: "github" },
    });
  });
});

describe("recordAudit: aislamiento por organización", () => {
  it("un registro de la organización A no se ve desde la B", async () => {
    await record(ctxOf("org-a"), {
      action: "repository.linked",
      entityType: "repository",
      entityId: "repo-1",
    });

    expect((await auditOf("org-a").list({ limit: 10, offset: 0 })).total).toBe(1);
    expect((await auditOf("org-b").list({ limit: 10, offset: 0 })).total).toBe(0);
  });

  it("ignora una organización que llegue entre los datos del registro", async () => {
    const hostile = {
      action: "repository.linked",
      entityType: "repository",
      entityId: "repo-1",
      orgId: "org-b",
    } as const;
    await record(ctxOf("org-a"), hostile);

    expect((await auditOf("org-a").list({ limit: 10, offset: 0 })).total).toBe(1);
    expect((await auditOf("org-b").list({ limit: 10, offset: 0 })).total).toBe(0);
  });
});
