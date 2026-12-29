import { describe, expect, it } from "vitest";
import { verifyGithubSignature } from "./github-webhook";

// Vector de ejemplo de la documentación de GitHub sobre validación de webhooks.
const SECRET = "It's a Secret to Everybody";
const BODY = "Hello, World!";
const SIGNATURE = "sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17";

describe("verifyGithubSignature", () => {
  it("accepts the signature of the body", () => {
    expect(verifyGithubSignature(BODY, SIGNATURE, SECRET)).toBe(true);
  });

  it("accepts the body as bytes", () => {
    expect(verifyGithubSignature(new TextEncoder().encode(BODY), SIGNATURE, SECRET)).toBe(true);
  });

  it("rejects a modified body", () => {
    expect(verifyGithubSignature(`${BODY} `, SIGNATURE, SECRET)).toBe(false);
  });

  it("rejects a signature made with another secret", () => {
    expect(verifyGithubSignature(BODY, SIGNATURE, "another secret")).toBe(false);
  });

  it.each([
    ["missing", null],
    ["empty", ""],
    ["without the sha256 prefix", SIGNATURE.slice("sha256=".length)],
    ["truncated", SIGNATURE.slice(0, -1)],
    // Mismo número de caracteres que una firma válida, pero más bytes.
    ["with non-ASCII characters", `${SIGNATURE.slice(0, -1)}ñ`],
  ])("rejects a signature that is %s", (_case, header) => {
    expect(verifyGithubSignature(BODY, header, SECRET)).toBe(false);
  });
});
