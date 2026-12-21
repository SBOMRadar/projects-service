# Tasks

## 1. Métrica de fallos de auditoría

- [ ] 1.1 Añadir a `src/lib/metrics.ts` el contador `audit_record_failures_total` con la etiqueta `reason` (`write_error` o `invalid_action`), junto a las métricas existentes. Se verifica con un test en `src/lib/metrics.test.ts` de que, tras incrementarlo con cada razón, `/api/v1/metrics` lo expone con esas series, y con `npm run typecheck` sin errores.

## 2. Componente de auditoría

- [ ] 2.1 Crear `src/services/audit.ts` con el catálogo vacío `AUDIT_ACTIONS` y el tipo `AuditAction`, el documento `AuditEntry` (extiende `OrgOwned`) y la fábrica `createAuditRecorder(actions)` que guarda el registro en la colección `audit_log` a través de `ScopedRepository`, tomando `userId`, `orgId` y `correlationId` del `ctx` y poniendo `createdAt` en el servidor (RNF-16); exportar `recordAudit = createAuditRecorder(AUDIT_ACTIONS)`. Se verifica con tests en `src/services/audit.test.ts`, con `mongodb-memory-server` y un catálogo de prueba, de: registro completo con todos los campos, registro sin `details`, registro con `details`, y registro acotado a la organización del token (un registro de la organización A no aparece al listar con la B y el `orgId` no se puede cambiar desde fuera).
- [ ] 2.2 Rechazar en ejecución las acciones fuera del catálogo y hacer que `recordAudit` nunca lance: ante una acción no permitida o un error de guardado, escribir `ctx.log.error`, incrementar `audit_record_failures_total` con su razón y terminar sin lanzar. Se verifica con tests en `src/services/audit.test.ts` de: acción fuera del catálogo (no se guarda, la métrica sube con `invalid_action` y no lanza) y fallo de guardado simulado con una colección que lanza (la métrica sube con `write_error`, se escribe el log y la promesa se resuelve sin error).

## 3. Documentación

- [ ] 3.1 Añadir la sección «Auditoría» a `docs/desarrollo/base.md`: cómo registrar una acción con `recordAudit`, cómo añadir una acción al catálogo y qué ocurre si falla el guardado; con un diagrama Mermaid de flujo de `recordAudit` (comprobación del catálogo, guardado y rama de fallo) y otro de componentes (`withApi`/`ctx`, `recordAudit`, `ScopedRepository`, `audit_log` y métrica). Se verifica comprobando que los dos diagramas se renderizan en la vista previa de Markdown y que el ejemplo de uso compila con `npm run typecheck`.

## 4. Cierre

- [ ] 4.1 Ejecutar `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test` y `npm run build`, y repasar que `docs/desarrollo/base.md` refleja lo construido. Se verifica con los cinco comandos sin errores.

## Workflow follow-up

- Revisión humana de la implementación antes de cada commit (un commit por tarea).
- Archivar el change (`/opsx:archive`) y abrir el PR con "Closes #39".
