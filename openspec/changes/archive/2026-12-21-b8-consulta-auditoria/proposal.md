# Proposal

Issue de origen: [#40 · B8 · Consulta de auditoría](https://github.com/SBOMRadar/projects-service/issues/40).
Requisitos que cubre: RNF-16. Relacionados: RNF-02 (aislamiento por organización) y RNF-12 (los listados responden en menos de 500 ms y van paginados; valor orientativo, pendiente de medir).

## Why

B7 dejó el registro de auditoría con un formato común, pero solo se puede escribir: nadie puede leerlo. El microfrontend necesita mostrar el histórico de acciones de la organización, y sin un endpoint de consulta el registro no sirve para nada. Además, B7 dejó la colección `audit_log` sin índices a propósito, a la espera de saber cómo se consulta; ahora se sabe.

## What Changes

- Nuevo endpoint `GET` paginado para consultar el registro de auditoría de la organización del token, con filtros por usuario, acción, entidad (tipo e id) y rango de fechas.
- Siempre acotado a la organización del token, con el mecanismo de aislamiento que ya existe: nunca se ve la auditoría de otra organización.
- Índices de la colección `audit_log` para que la consulta cumpla el RNF-12 (menos de 500 ms, paginada). Se eligen en el diseño según los filtros.
- El endpoint se documenta en OpenAPI y su guía se añade a `docs/desarrollo/base.md`.
- Cualquier usuario autenticado de la organización puede consultar la auditoría. Es una decisión provisional hasta acordar con Identidad los roles; ver «Acuerdos pendientes».

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `base`: se añade el requisito de consulta del registro de auditoría (RNF-16): filtros, paginación y aislamiento por organización.

## Impact

- Código nuevo: una ruta bajo `src/app/api/v1` (su ruta exacta se decide en el diseño) y la función de lectura en `src/services/audit.ts`, que reutiliza `ScopedRepository.list`.
- Documentación OpenAPI nueva en `src/lib/openapi/` y sección de consulta en `docs/desarrollo/base.md`.
- Índices nuevos en la colección `audit_log`; cuáles y cómo se crean se decide en el diseño.
- No cambia ninguna ruta existente ni el formato del registro; no hay cambios incompatibles.
- Depende de B7 (#39), ya mergeado.

## Fuera de alcance

- Restringir la consulta por rol (ver «Acuerdos pendientes»).
- Exportar el histórico, agregaciones o estadísticas.
- Modificar o borrar registros: la auditoría es de solo lectura.
- Plazo de conservación o borrado de registros antiguos.

## Acuerdos pendientes con otros microservicios

- **Identidad:** nombres de los roles y cuáles pueden consultar la auditoría (por ejemplo, un rol de dirección). Mientras no se acuerden, la consulta queda abierta a cualquier usuario autenticado de la organización. Cuando Identidad los confirme, habrá que restringirla con otro change.
