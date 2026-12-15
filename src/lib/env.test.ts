import { afterEach, describe, expect, it } from "vitest";
import { requireEnv } from "./env";

describe("requireEnv", () => {
  afterEach(() => {
    delete process.env.TEST_VAR;
  });

  it("devuelve el valor si existe", () => {
    process.env.TEST_VAR = "abc";
    expect(requireEnv("TEST_VAR")).toBe("abc");
  });

  it("lanza un error si falta", () => {
    expect(() => requireEnv("TEST_VAR")).toThrow(/TEST_VAR/);
  });
});
