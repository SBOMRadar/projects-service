import type { Role } from "./jwt";

/**
 * Qué roles tiene cada permiso. El cuadro completo está en docs/contratos/identidad.md;
 * aquí se añade cada permiso cuando existe la ruta que lo exige.
 */
export const PERMISSIONS = {
  "audit:read": ["OWNER", "ADMIN", "COMPLIANCE_OFFICER"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function hasPermission(role: Role, permission: Permission): boolean {
  const roles: readonly Role[] = PERMISSIONS[permission];
  return roles.includes(role);
}
