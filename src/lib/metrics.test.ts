import { describe, expect, it } from "vitest";
import { routeLabel } from "./metrics";

describe("routeLabel", () => {
  it("deja intacta una ruta sin parámetros", () => {
    expect(routeLabel("/api/v1/projects", {})).toBe("/api/v1/projects");
  });

  it("sustituye el valor del parámetro por su nombre", () => {
    expect(routeLabel("/api/v1/projects/42", { id: "42" })).toBe("/api/v1/projects/{id}");
  });

  it("sustituye varios parámetros", () => {
    expect(
      routeLabel("/api/v1/projects/42/sources/abc", { projectId: "42", sourceId: "abc" }),
    ).toBe("/api/v1/projects/{projectId}/sources/{sourceId}");
  });

  it("compara los valores decodificados", () => {
    expect(routeLabel("/api/v1/projects/mi%20proyecto", { id: "mi proyecto" })).toBe(
      "/api/v1/projects/{id}",
    );
  });

  it("no falla con una secuencia de escape inválida en la URL", () => {
    expect(routeLabel("/api/v1/projects/%E0%A4%A", { id: "otro" })).toBe(
      "/api/v1/projects/%E0%A4%A",
    );
  });
});
