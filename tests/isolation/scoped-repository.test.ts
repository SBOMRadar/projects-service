import type { MongoMemoryServer } from "mongodb-memory-server";
import { MongoClient, type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MAX_PAGE_SIZE } from "@/infrastructure/scoped-repository";
import { exampleRepository, type ExampleDoc } from "../helpers/example-resource";
import { startMongo } from "@/infrastructure/testing/mongo";

let server: MongoMemoryServer;
let client: MongoClient;
let db: Db;

const orgA = () => exampleRepository(db, "org-a");
const orgB = () => exampleRepository(db, "org-b");

beforeAll(async () => {
  server = await startMongo();
  client = await MongoClient.connect(server.getUri());
  db = client.db("isolation");
}, 60_000);

afterAll(async () => {
  await client.close();
  await server.stop();
});

beforeEach(async () => {
  await db.collection("examples").deleteMany({});
});

describe("ScopedRepository: insert", () => {
  it("asigna un id UUID y la organización del repositorio", async () => {
    const doc = await orgA().insert({ title: "uno" });

    expect(doc.orgId).toBe("org-a");
    expect(doc._id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await db.collection("examples").findOne({ _id: doc._id as never })).toMatchObject({
      title: "uno",
      orgId: "org-a",
    });
  });

  it("ignora un orgId o un _id que vengan en los datos recibidos", async () => {
    const hostile = { title: "uno", orgId: "org-b", _id: "mio" } as unknown as { title: string };
    const doc = await orgA().insert(hostile);

    expect(doc.orgId).toBe("org-a");
    expect(doc._id).not.toBe("mio");
    expect(await orgB().findById(doc._id)).toBeNull();
  });
});

describe("ScopedRepository: findById", () => {
  it("devuelve un recurso de la propia organización", async () => {
    const doc = await orgA().insert({ title: "uno" });

    expect(await orgA().findById(doc._id)).toEqual(doc);
  });

  it("no encuentra un recurso de otra organización", async () => {
    const doc = await orgA().insert({ title: "uno" });

    expect(await orgB().findById(doc._id)).toBeNull();
  });

  it("devuelve null para un id inexistente o mal formado", async () => {
    expect(await orgA().findById("no-existe")).toBeNull();
    expect(await orgA().findById("")).toBeNull();
  });
});

describe("ScopedRepository: list con orden", () => {
  it("sin `sort` ordena por _id, como hasta ahora", async () => {
    for (const title of ["c", "a", "b"]) await orgA().insert({ title });

    const { items } = await orgA().list({ limit: 10, offset: 0 });

    const ids = items.map((d) => d._id);
    expect(ids).toEqual([...ids].sort());
  });

  it("con `sort` ordena por ese criterio, con el _id para desempatar", async () => {
    for (const title of ["b", "a", "c", "a"]) await orgA().insert({ title });

    const { items } = await orgA().list({ limit: 10, offset: 0 }, undefined, {
      title: -1,
      _id: -1,
    });

    expect(items.map((d) => d.title)).toEqual(["c", "b", "a", "a"]);
    const ties = items.filter((d) => d.title === "a").map((d) => d._id);
    expect(ties).toEqual([...ties].sort().reverse());
  });

  it("el orden no saca recursos de otra organización", async () => {
    await orgA().insert({ title: "a1" });
    await orgB().insert({ title: "b1" });

    const page = await orgA().list({ limit: 10, offset: 0 }, undefined, { title: -1 });

    expect(page.items.map((d) => d.title)).toEqual(["a1"]);
    expect(page.total).toBe(1);
  });

  it("las páginas con `sort` no repiten ni saltan recursos", async () => {
    for (let i = 0; i < 5; i++) await orgA().insert({ title: "igual" });
    const sort = { title: -1, _id: -1 } as const;

    const pages = [
      await orgA().list({ limit: 2, offset: 0 }, undefined, sort),
      await orgA().list({ limit: 2, offset: 2 }, undefined, sort),
      await orgA().list({ limit: 2, offset: 4 }, undefined, sort),
    ];

    const ids = pages.flatMap((p) => p.items.map((d) => d._id));
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
  });
});

describe("ScopedRepository: list", () => {
  it("devuelve solo los recursos de la organización y su total", async () => {
    await orgA().insert({ title: "a1" });
    await orgA().insert({ title: "a2" });
    await orgB().insert({ title: "b1" });

    const page = await orgA().list({ limit: 10, offset: 0 });

    expect(page.items.map((d) => d.title).sort()).toEqual(["a1", "a2"]);
    expect(page.total).toBe(2);
  });

  it("un filtro que pide otra organización no la alcanza", async () => {
    await orgB().insert({ title: "b1" });

    const page = await orgA().list({ limit: 10, offset: 0 }, { orgId: "org-b" });

    expect(page.items).toEqual([]);
    expect(page.total).toBe(0);
  });

  it("pagina con límite y desplazamiento, con un orden estable", async () => {
    for (let i = 0; i < 5; i++) await orgA().insert({ title: `t${i}` });

    const first = await orgA().list({ limit: 2, offset: 0 });
    const second = await orgA().list({ limit: 2, offset: 2 });
    const third = await orgA().list({ limit: 2, offset: 4 });

    const ids = [...first.items, ...second.items, ...third.items].map((d) => d._id);
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
    expect(ids).toEqual([...ids].sort());
    expect(first.total).toBe(5);
  });

  it(`nunca devuelve más de ${MAX_PAGE_SIZE} recursos, aunque se pida más`, async () => {
    const docs = Array.from({ length: MAX_PAGE_SIZE + 5 }, (_, i) => ({
      _id: `id-${String(i).padStart(3, "0")}`,
      orgId: "org-a",
      title: `t${i}`,
    }));
    await db.collection<ExampleDoc>("examples").insertMany(docs);

    const page = await orgA().list({ limit: 1000, offset: 0 });

    expect(page.items).toHaveLength(MAX_PAGE_SIZE);
    expect(page.limit).toBe(MAX_PAGE_SIZE);
    expect(page.total).toBe(MAX_PAGE_SIZE + 5);
  });

  it("corrige un límite o un desplazamiento no válidos", async () => {
    await orgA().insert({ title: "a1" });

    const page = await orgA().list({ limit: -3, offset: Number.NaN });

    expect(page.limit).toBe(1);
    expect(page.offset).toBe(0);
    expect(page.items).toHaveLength(1);
  });

  it("devuelve una página vacía si el desplazamiento supera el total", async () => {
    await orgA().insert({ title: "a1" });

    const page = await orgA().list({ limit: 10, offset: 50 });

    expect(page.items).toEqual([]);
    expect(page.total).toBe(1);
  });
});

describe("ScopedRepository: update", () => {
  it("actualiza un recurso de la propia organización y devuelve el resultado", async () => {
    const doc = await orgA().insert({ title: "viejo" });

    const updated = await orgA().update(doc._id, { title: "nuevo" });

    expect(updated).toMatchObject({ _id: doc._id, title: "nuevo", orgId: "org-a" });
  });

  it("no toca un recurso de otra organización y devuelve null", async () => {
    const doc = await orgA().insert({ title: "viejo" });

    expect(await orgB().update(doc._id, { title: "hackeado" })).toBeNull();
    expect((await orgA().findById(doc._id))?.title).toBe("viejo");
  });

  it("no permite cambiar la organización ni el id", async () => {
    const doc = await orgA().insert({ title: "uno" });
    const hostile = { orgId: "org-b", _id: "otro", title: "dos" } as unknown as { title: string };

    const updated = await orgA().update(doc._id, hostile);

    expect(updated).toMatchObject({ _id: doc._id, orgId: "org-a", title: "dos" });
    expect(await orgB().findById(doc._id)).toBeNull();
  });

  it("sin cambios devuelve el recurso tal cual", async () => {
    const doc = await orgA().insert({ title: "uno" });

    expect(await orgA().update(doc._id, {})).toEqual(doc);
    expect(await orgB().update(doc._id, {})).toBeNull();
  });
});

describe("ScopedRepository: delete", () => {
  it("borra un recurso de la propia organización", async () => {
    const doc = await orgA().insert({ title: "uno" });

    expect(await orgA().delete(doc._id)).toBe(true);
    expect(await orgA().findById(doc._id)).toBeNull();
  });

  it("no borra un recurso de otra organización y devuelve false", async () => {
    const doc = await orgA().insert({ title: "uno" });

    expect(await orgB().delete(doc._id)).toBe(false);
    expect(await orgA().findById(doc._id)).not.toBeNull();
  });

  it("devuelve false si el recurso no existe", async () => {
    expect(await orgA().delete("no-existe")).toBe(false);
  });
});
