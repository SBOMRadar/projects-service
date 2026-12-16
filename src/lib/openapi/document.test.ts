import { Validator } from "@seriousme/openapi-schema-validator";
import { describe, expect, it } from "vitest";
import { generateOpenApiDocument } from "./document";

const doc = generateOpenApiDocument();

describe("documento OpenAPI", () => {
  it("es un documento OpenAPI 3.1 válido", async () => {
    const result = await new Validator().validate(JSON.parse(JSON.stringify(doc)));

    expect(result.valid, JSON.stringify(result.valid ? [] : result.errors)).toBe(true);
    expect(doc.openapi).toBe("3.1.0");
  });

  it("describe los endpoints base bajo /api/v1", () => {
    expect(Object.keys(doc.paths ?? {}).sort()).toEqual([
      "/api/v1/health/live",
      "/api/v1/health/ready",
      "/api/v1/metrics",
      "/api/v1/openapi.json",
    ]);
  });

  it("declara la seguridad con JWT y la exige por defecto", () => {
    expect(doc.components?.securitySchemes?.bearerAuth).toMatchObject({
      type: "http",
      scheme: "bearer",
      bearerFormat: "JWT",
    });
    expect(doc.security).toEqual([{ bearerAuth: [] }]);
  });

  it("marca las rutas públicas sin seguridad", () => {
    for (const path of Object.keys(doc.paths ?? {})) {
      expect(doc.paths?.[path]?.get?.security, path).toEqual([]);
    }
  });

  it("define el esquema de error problem+json con el id de correlación", () => {
    expect(doc.components?.schemas?.Problem).toMatchObject({
      type: "object",
      required: expect.arrayContaining([
        "type",
        "title",
        "status",
        "detail",
        "instance",
        "correlationId",
      ]),
    });
  });

  it("las respuestas de error usan el esquema Problem con application/problem+json", () => {
    const ready = doc.paths?.["/api/v1/health/ready"]?.get?.responses;

    for (const status of ["503", "500"]) {
      expect(ready?.[status]).toMatchObject({
        content: {
          "application/problem+json": { schema: { $ref: "#/components/schemas/Problem" } },
        },
      });
    }
  });

  it("las respuestas correctas documentan la cabecera X-Correlation-Id", () => {
    const live = doc.paths?.["/api/v1/health/live"]?.get?.responses?.["200"];

    expect(live).toMatchObject({ headers: { "X-Correlation-Id": expect.anything() } });
  });
});
