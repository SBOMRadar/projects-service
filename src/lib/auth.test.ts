import { beforeEach, describe, expect, it, vi } from "vitest";
import { authenticate } from "./auth";
import { UnauthenticatedError } from "./errors";

const { verifyAccessToken } = vi.hoisted(() => ({ verifyAccessToken: vi.fn() }));
vi.mock("./jwt", () => ({ verifyAccessToken }));

const user = { userId: "user-1", orgId: "org-1", role: "OWNER" as const };

function requestWith(authorization?: string) {
  return new Request("http://localhost/api/v1/things", {
    headers: authorization === undefined ? {} : { Authorization: authorization },
  });
}

beforeEach(() => {
  verifyAccessToken.mockReset().mockResolvedValue(user);
});

describe("authenticate", () => {
  it("valida el token de Authorization: Bearer y devuelve el usuario", async () => {
    expect(await authenticate(requestWith("Bearer abc.def.ghi"))).toEqual(user);
    expect(verifyAccessToken).toHaveBeenCalledWith("abc.def.ghi");
  });

  it("no distingue mayúsculas en el esquema", async () => {
    await authenticate(requestWith("bearer abc.def.ghi"));
    expect(verifyAccessToken).toHaveBeenCalledWith("abc.def.ghi");
  });

  it.each([
    ["sin cabecera", undefined],
    ["con otro esquema", "Basic dXNlcjpwYXNz"],
    ["sin token", "Bearer "],
    ["con el token en dos partes", "Bearer abc def"],
  ])("responde 401 %s sin llamar a la validación", async (_caso, header) => {
    const error = await authenticate(requestWith(header)).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(UnauthenticatedError);
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });

  it("propaga el 401 de un token inválido", async () => {
    verifyAccessToken.mockRejectedValue(new UnauthenticatedError("Invalid or expired token."));

    await expect(authenticate(requestWith("Bearer malo"))).rejects.toBeInstanceOf(
      UnauthenticatedError,
    );
  });
});
