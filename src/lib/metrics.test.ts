import { beforeEach, describe, expect, it } from "vitest";
import { GET as getMetrics } from "@/app/api/v1/metrics/route";
import { metrics, routeLabel } from "./metrics";

describe("audit_record_failures_total", () => {
  beforeEach(() => {
    metrics.auditFailures.reset();
  });

  it("aparece en /api/v1/metrics con una serie por razón", async () => {
    metrics.auditFailures.inc({ reason: "write_error" });
    metrics.auditFailures.inc({ reason: "invalid_action" });
    metrics.auditFailures.inc({ reason: "invalid_action" });

    const text = await (await getMetrics(new Request("http://localhost/api/v1/metrics"))).text();

    expect(text).toContain("# TYPE audit_record_failures_total counter");
    expect(text).toContain('audit_record_failures_total{reason="write_error"} 1');
    expect(text).toContain('audit_record_failures_total{reason="invalid_action"} 2');
  });
});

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
