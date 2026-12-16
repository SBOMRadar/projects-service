import { describe, expect, it } from "vitest";
import { generateOpenApiDocument } from "@/lib/openapi/document";

/** `/src/app/api/v1/projects/[id]/route.ts` → `/api/v1/projects/{id}` */
function toOpenApiPath(file: string): string {
  return file
    .replace("/src/app", "")
    .replace(/\/route\.ts$/, "")
    .replace(/\[(\w+)\]/g, "{$1}");
}

describe("guardián de OpenAPI", () => {
  it("la documentación coincide con las rutas reales de src/app/api", () => {
    const files = Object.keys(import.meta.glob("/src/app/api/**/route.ts"));
    // La ruta comodín de rutas desconocidas no es un endpoint que se documente.
    const routes = files.filter((file) => !file.includes("[...")).map(toOpenApiPath);
    const documented = Object.keys(generateOpenApiDocument().paths ?? {});

    expect(
      routes.filter((route) => !documented.includes(route)),
      "rutas sin documentar",
    ).toEqual([]);
    expect(
      documented.filter((path) => !routes.includes(path)),
      "documentadas sin ruta",
    ).toEqual([]);
  });

  it("traduce las rutas dinámicas al formato de OpenAPI", () => {
    expect(toOpenApiPath("/src/app/api/v1/projects/[id]/sources/[sourceId]/route.ts")).toBe(
      "/api/v1/projects/{id}/sources/{sourceId}",
    );
  });
});
