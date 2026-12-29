import { describe, expect, it } from "vitest";
import { ROLES } from "./jwt";
import { hasPermission } from "./permissions";

describe("audit:read", () => {
  it("lo tienen solo OWNER, ADMIN y COMPLIANCE_OFFICER", () => {
    expect(ROLES.filter((role) => hasPermission(role, "audit:read"))).toEqual([
      "OWNER",
      "ADMIN",
      "COMPLIANCE_OFFICER",
    ]);
  });
});
