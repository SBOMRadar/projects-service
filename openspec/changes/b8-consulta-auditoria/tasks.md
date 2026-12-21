# Tasks

## 1. Orden configurable en `ScopedRepository`

- [x] 1.1 Añadir a `ScopedRepository.list` un tercer parámetro opcional `sort`, con `{ _id: 1 }` por defecto, en `src/infrastructure/scoped-repository.ts`, y actualizar el comentario de la clase. Se verifica con tests en `tests/isolation/scoped-repository.test.ts` de que, sin `sort`, el orden sigue siendo por `_id`, y de que con `{ createdAt: -1 }` el resultado sale del más reciente al más antiguo y sigue acotado a la organización; y con `npm run typecheck` sin errores.

## 2. Índice de la auditoría

- [ ] 2.1 Crear en `src/services/audit.ts` la función `ensureAuditIndexes(db)`, que crea el índice `{ orgId: 1, createdAt: -1, _id: -1 }` en `audit_log` y memoriza la promesa por base de datos (`WeakMap<Db, Promise<void>>`) para hacerlo una sola vez por proceso; si falla, no memoriza el fallo para que se reintente. Se verifica con tests en `src/services/audit.test.ts`, con `mongodb-memory-server`, de que el índice existe tras llamarla, de que llamarla varias veces es inocua y de que, tras un fallo de `createIndex` simulado, la siguiente llamada lo reintenta.

## 3. Lectura del registro

- [ ] 3.1 Crear el esquema Zod de los parámetros de consulta (`userId`, `action`, `entityType`, `entityId`, `from`, `to`, `limit`, `offset`) en `src/services/audit-query.ts`: textos no vacíos de hasta 256 caracteres, fechas ISO 8601 con zona horaria, `from` no posterior a `to`, `limit` de 1 a 100 (20 por defecto) y `offset` ≥ 0 (0 por defecto); los fallos se convierten en `ValidationError` con los campos inválidos. Se verifica con tests unitarios en `src/services/audit-query.test.ts` de valores por defecto, cada filtro válido, fecha sin zona horaria o inexistente, rango invertido, `limit` 0 y 101, `offset` negativo y un parámetro desconocido (se ignora).
- [ ] 3.2 Crear `listAudit(ctx, query)` en `src/services/audit.ts`: llama a `ensureAuditIndexes` (si falla, registra el error con `ctx.log` y continúa), construye el filtro solo con los campos recibidos (`createdAt` con `$gte` y `$lte` para el rango) y llama a `ScopedRepository.list` con orden `{ createdAt: -1, _id: -1 }`. Se verifica con tests en `src/services/audit.test.ts` de: listado del más reciente al más antiguo con total, tamaño y desplazamiento; paginación; cada filtro por separado (usuario, acción, tipo de entidad, id de entidad); rango de fechas inclusivo en ambos extremos; filtros combinados; sin resultados; solo registros de la organización del token, incluso filtrando por algo que solo existe en otra; y que el listado usa el índice (`explain` con `IXSCAN` y sin ordenación en memoria).

## 4. Endpoint y OpenAPI

- [ ] 4.1 Crear `GET /api/v1/audit-log` en `src/app/api/v1/audit-log/route.ts` con `routeHandlers`: valida la consulta con el esquema, llama a `listAudit` con el `ctx` y responde 200 con `{ items, total, limit, offset }`; documentarlo en `src/lib/openapi/base.ts` con el mismo esquema, la respuesta 200 y los errores 400, 401 y 500. Se verifica con tests de ruta en `src/app/api/v1/audit-log/route.test.ts`, con el JWT real y MongoDB en memoria, de: 200 con registros de la propia organización; 401 sin token; 400 `problem+json` con filtro mal formado y con paginación fuera de límites; una organización indicada en la consulta se ignora; y 405 para otros métodos; y con el test guardián `tests/guard/openapi.test.ts` en verde.

## 5. Documentación

- [ ] 5.1 Ampliar la sección «Auditoría» de `docs/desarrollo/base.md` con cómo consultar el registro (parámetros, ejemplo de petición y de respuesta), el índice y por qué se crea de forma perezosa, y que cualquier usuario de la organización puede consultarlo hasta acordar los roles con Identidad. Se verifica comprobando que el ejemplo de petición coincide con el comportamiento de los tests de la ruta y con `npm run format:check` sin errores.

## 6. Cierre

- [ ] 6.1 Ejecutar `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test` y `npm run build`, y repasar que `docs/desarrollo/base.md` refleja lo construido. Se verifica con los cinco comandos sin errores.

## Workflow follow-up

- Revisión humana de la implementación antes de cada commit (un commit por tarea).
- Archivar el change (`/opsx:archive`) y abrir el PR con "Closes #40".
