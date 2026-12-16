import { describe, expect, it } from "vitest";
import { CORRELATION_HEADER, resolveCorrelationId } from "./correlation";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function headersWith(value: string): Headers {
  return new Headers({ [CORRELATION_HEADER]: value });
}

describe("resolveCorrelationId", () => {
  it("conserva el identificador recibido si es válido", () => {
    expect(resolveCorrelationId(headersWith("abc-123_XYZ"))).toBe("abc-123_XYZ");
  });

  it("acepta un identificador de exactamente 128 caracteres", () => {
    const id = "a".repeat(128);
    expect(resolveCorrelationId(headersWith(id))).toBe(id);
  });

  it("genera un UUID si la cabecera falta", () => {
    expect(resolveCorrelationId(new Headers())).toMatch(UUID);
  });

  it("genera un identificador distinto en cada petición", () => {
    const first = resolveCorrelationId(new Headers());
    const second = resolveCorrelationId(new Headers());
    expect(first).not.toBe(second);
  });

  it.each([
    ["demasiado largo", "a".repeat(129)],
    ["vacío", ""],
    ["con espacios", "abc def"],
    ["con caracteres no permitidos", "abc;<script>"],
  ])("descarta y sustituye un identificador %s", (_caso, value) => {
    const id = resolveCorrelationId(headersWith(value));
    expect(id).toMatch(UUID);
    expect(id).not.toBe(value);
  });
});
