import { MongoMemoryServer } from "mongodb-memory-server";
import { MongoClient, type Db } from "mongodb";
import pino, { type Logger } from "pino";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { metrics } from "@/lib/metrics";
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

describe("recordAudit: fallos", () => {
  const entry = { entityType: "repository", entityId: "repo-1" };

  /** Valor actual del contador para una razón. */
  const failures = async (reason: string) =>
    (await metrics.auditFailures.get()).values.find((v) => v.labels.reason === reason)?.value ?? 0;

  const ctxWithLog = () => {
    const error = vi.fn();
    const ctx = { ...ctxOf("org-a"), log: { error } as unknown as Logger };
    return { ctx, error };
  };

  beforeEach(() => {
    metrics.auditFailures.reset();
  });

  it("no guarda una acción fuera del catálogo, cuenta invalid_action y no lanza", async () => {
    const { ctx, error } = ctxWithLog();

    await expect(
      record(ctx, { ...entry, action: "repository.deleted" as "repository.linked" }),
    ).resolves.toBeUndefined();

    expect((await auditOf("org-a").list({ limit: 10, offset: 0 })).total).toBe(0);
    expect(await failures("invalid_action")).toBe(1);
    expect(await failures("write_error")).toBe(0);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it("si falla el guardado, cuenta write_error, lo escribe en el log y no lanza", async () => {
    const failingDb = {
      collection: () => ({ insertOne: () => Promise.reject(new Error("mongo caído")) }),
    } as unknown as Db;
    const failing = createAuditRecorder(["repository.linked"], async () => failingDb);
    const { ctx, error } = ctxWithLog();

    await expect(failing(ctx, { ...entry, action: "repository.linked" })).resolves.toBeUndefined();

    expect(await failures("write_error")).toBe(1);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0][0]).toMatchObject({
      reason: "write_error",
      action: "repository.linked",
      entityId: "repo-1",
    });
  });

  it("si no se puede obtener la base de datos, tampoco lanza", async () => {
    const noDb = createAuditRecorder(["repository.linked"], () =>
      Promise.reject(new Error("sin conexión")),
    );
    const { ctx } = ctxWithLog();

    await expect(noDb(ctx, { ...entry, action: "repository.linked" })).resolves.toBeUndefined();
    expect(await failures("write_error")).toBe(1);
  });

  it("no lanza aunque el log falle al avisar del error", async () => {
    const failing = createAuditRecorder(["repository.linked"], () =>
      Promise.reject(new Error("sin conexión")),
    );
    const ctx = {
      ...ctxOf("org-a"),
      log: {
        error: () => {
          throw new Error("log roto");
        },
      } as unknown as Logger,
    };

    await expect(failing(ctx, { ...entry, action: "repository.linked" })).resolves.toBeUndefined();
  });
});
