# Proposal

Issue: [#44 · B11 Cerrar el contrato JWT con Identidad](https://github.com/SBOMRadar/projects-service/issues/44).
Requisitos: RNF-01 (autenticación), RNF-02 (aislamiento), RNF-09 (llamadas a Identidad) y
RNF-16 (auditoría).

## Why

La API valida el JWT con un contrato provisional que no coincide con lo que Identidad va a
emitir ([contrato](../../../docs/contratos/identidad.md)): no aceptaría sus tokens. Además,
cualquier usuario de la organización puede consultar la auditoría, porque faltaban los roles.

## What Changes

- **BREAKING** La organización llega en `org` (antes `org_id`) y el rol en `org_role`, uno
  solo (antes `roles`, una lista).
- **BREAKING** Un token sin `org_role`, o con un rol que no sea `OWNER`, `ADMIN`,
  `COMPLIANCE_OFFICER`, `DEVELOPER` o `VIEWER`, se rechaza con 401.
- **BREAKING** La firma es `RS256` y las claves se obtienen del JWKS de Identidad, por `kid`,
  con caché y nueva petición si llega un `kid` desconocido.
- **BREAKING** Se eliminan `IDENTITY_JWT_PUBLIC_KEY` e `IDENTITY_JWT_ALGORITHM`; `iss` y la
  URL del JWKS se configuran por variables de entorno.
- Se comprueban `iss` y `aud` (`sbom-radar`).
- Solo `OWNER`, `ADMIN` y `COMPLIANCE_OFFICER` consultan la auditoría; el resto recibe 403.
- Un script simula a Identidad en local: sirve el JWKS y genera tokens de cada rol.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `base`: cambian la autenticación con el JWT de Identidad (claims, claves, `iss` y `aud`) y
  quién puede consultar el registro de auditoría.

## Impact

- **Código:** `src/lib/jwt.ts`, el usuario autenticado (`ctx.user`), los errores (403 nuevo),
  la ruta `GET /api/v1/audit-log` y su documentación OpenAPI.
- **Tests:** los que firman tokens (`jwt`, `audit-log` y los de aislamiento).
- **Configuración y docs:** `.env.example`, los `.env` locales de cada persona, `package.json`,
  `docs/desarrollo/base.md` (incluidos sus diagramas) y `docs/contratos/identidad.md`.
- **Dependencias:** ninguna nueva prevista; `jose` ya admite JWKS.

## Fuera de alcance

- Permisos de las demás acciones del cuadro de roles: se aplican al crear cada ruta.
- Rutas `/internal/v1` y tokens de servicio (#31 y #32).
- `plan_holder` y `pricing_token` (#26).
- El contrato con Vulnerabilidades (#56).

## Acuerdos pendientes

- **Identidad:** los acuerdos comunes todavía admiten cambios; si cambia el token, habrá que
  ajustar el código. Quedan por confirmar nuestro `client_id`, el `aud`, los `scope` y el
  `iss` en la nube.
- Mientras no conectemos con Identidad, la validación solo se comprueba contra el simulador.
