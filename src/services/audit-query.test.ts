import { describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/errors";
import { parseAuditQuery } from "./audit-query";

const parse = (query = "") => parseAuditQuery(new URLSearchParams(query));

/** Los campos inválidos que reporta una consulta rechazada. */
function invalidFields(query: string): string[] {
  try {
    parse(query);
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationError);
    return (error as ValidationError).errors.map((e) => e.field);
  }
  throw new Error(`La consulta «${query}» debería ser inválida`);
}

describe("parseAuditQuery: valores por defecto", () => {
  it("sin parámetros, sin filtros y con la primera página de 20", () => {
    expect(parse()).toEqual({ limit: 20, offset: 0 });
  });
});

describe("parseAuditQuery: filtros válidos", () => {
  it("acepta cada filtro de texto", () => {
    expect(
      parse("userId=user-1&action=repository.unlinked&entityType=repository&entityId=r1"),
    ).toEqual({
      userId: "user-1",
      action: "repository.unlinked",
      entityType: "repository",
      entityId: "r1",
      limit: 20,
      offset: 0,
    });
  });

  it("acepta entityType o entityId por separado", () => {
    expect(parse("entityType=repository")).toMatchObject({ entityType: "repository" });
    expect(parse("entityId=r1")).toMatchObject({ entityId: "r1" });
  });

  it("convierte las fechas a Date, con zona horaria o desfase", () => {
    const query = parse("from=2026-12-01T00:00:00Z&to=2026-12-31T23:59:59.999%2B01:00");

    expect(query.from).toEqual(new Date("2026-12-01T00:00:00Z"));
    expect(query.to).toEqual(new Date("2026-12-31T22:59:59.999Z"));
  });

  it("acepta from igual a to", () => {
    expect(() => parse("from=2026-12-01T00:00:00Z&to=2026-12-01T00:00:00Z")).not.toThrow();
  });

  it("acepta limit 1 y 100, y offset 0 y grandes", () => {
    expect(parse("limit=1&offset=0")).toMatchObject({ limit: 1, offset: 0 });
    expect(parse("limit=100&offset=5000")).toMatchObject({ limit: 100, offset: 5000 });
  });
});

describe("parseAuditQuery: consultas inválidas", () => {
  it("rechaza una fecha sin zona horaria", () => {
    expect(invalidFields("from=2026-12-01T00:00:00")).toEqual(["from"]);
  });

  it("rechaza una fecha sin hora", () => {
    expect(invalidFields("to=2026-12-31")).toEqual(["to"]);
  });

  it("rechaza una fecha inexistente o con texto", () => {
    expect(invalidFields("from=2026-02-30T00:00:00Z")).toEqual(["from"]);
    expect(invalidFields("to=ayer")).toEqual(["to"]);
  });

  it("rechaza un rango invertido", () => {
    expect(invalidFields("from=2026-12-31T00:00:00Z&to=2026-12-01T00:00:00Z")).toEqual(["from"]);
  });

  it("rechaza limit 0, 101, negativo, decimal o con texto", () => {
    for (const limit of ["0", "101", "-5", "1.5", "diez", ""]) {
      expect(invalidFields(`limit=${limit}`)).toEqual(["limit"]);
    }
  });

  it("rechaza un offset negativo, decimal o con texto", () => {
    for (const offset of ["-1", "0.5", "x", ""]) {
      expect(invalidFields(`offset=${offset}`)).toEqual(["offset"]);
    }
  });

  it("rechaza un filtro de texto vacío o demasiado largo", () => {
    expect(invalidFields("userId=")).toEqual(["userId"]);
    expect(invalidFields(`action=${"a".repeat(257)}`)).toEqual(["action"]);
    expect(parse(`action=${"a".repeat(256)}`).action).toHaveLength(256);
  });

  it("reporta todos los campos inválidos a la vez", () => {
    expect(invalidFields("limit=0&offset=-1&from=x").sort()).toEqual(["from", "limit", "offset"]);
  });
});

describe("parseAuditQuery: parámetros desconocidos", () => {
  it("ignora un orgId y cualquier otro parámetro", () => {
    const query = parse("orgId=org-b&sort=asc&userId=user-1");

    expect(query).toEqual({ userId: "user-1", limit: 20, offset: 0 });
  });

  it("si un parámetro se repite, vale el primero", () => {
    expect(parse("userId=uno&userId=dos").userId).toBe("uno");
  });
});
