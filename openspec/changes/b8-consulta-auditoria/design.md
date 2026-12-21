# Design

## Context

Motivación y alcance: ver `proposal.md`. Requisito: RNF-16 (consulta) en `specs/base/spec.md`.

Piezas existentes que se reutilizan:

- `src/services/audit.ts` (B7): catálogo, `AuditEntry` y la colección `audit_log`. B7 la dejó sin índices.
- `ScopedRepository.list(page, filter?)`: añade el `orgId` a la consulta, limita el tamaño de página a `MAX_PAGE_SIZE` (100) y devuelve `{ items, total, limit, offset }`. Hoy **ordena siempre por `_id`**, que es un UUID sin orden temporal.
- `withApi`/`routeHandlers`, `ValidationError` (400 con lista de campos) y el registro OpenAPI (`src/lib/openapi/base.ts`). Un test guardián falla si una ruta no está en el documento OpenAPI.
- `zod` ya es dependencia y es la fuente única del esquema (validación y OpenAPI).

## Goals / Non-Goals

**Goals:**

- Que la consulta tome del token la organización y no pueda leer otra, usando `ScopedRepository`.
- Que el orden (más reciente primero) y las páginas sean estables y salgan de un índice.
- Que una petición mal formada se rechace con 400 antes de tocar la base de datos.

**Non-Goals:**

- Restringir por rol (acuerdo pendiente con Identidad, ver `proposal.md`).
- Medir el RNF-12 (500 ms): es un valor orientativo y está pendiente de medir. Aquí solo se garantiza que la consulta usa el índice.
- Índices por usuario, acción o entidad (decisión del equipo; ver decisión 4).

## Decisions

### 1. Ruta y parámetros: `GET /api/v1/audit-log`

Ruta `src/app/api/v1/audit-log/route.ts`, con `routeHandlers({ GET })` y JWT obligatorio. Parámetros de consulta, todos opcionales:

| Parámetro    | Qué filtra                                     | Regla                                              |
| ------------ | ---------------------------------------------- | -------------------------------------------------- |
| `userId`     | Usuario que realizó la acción (`sub`)          | Texto no vacío, hasta 256 caracteres               |
| `action`     | Acción                                         | Texto no vacío, hasta 256 caracteres               |
| `entityType` | Tipo de entidad                                | Texto no vacío, hasta 256 caracteres               |
| `entityId`   | Id de la entidad                               | Texto no vacío, hasta 256 caracteres               |
| `from`       | Fecha de inicio, inclusive                     | ISO 8601 con zona horaria (`2026-12-31T00:00:00Z`) |
| `to`         | Fecha de fin, inclusive                        | ISO 8601 con zona horaria                          |
| `limit`      | Tamaño de página                               | Entero de 1 a 100; 20 por defecto                  |
| `offset`     | Desplazamiento                                 | Entero ≥ 0; 0 por defecto                          |

- **Alternativas descartadas para la ruta** (decididas con el equipo): `/audit` (ambigua) y `/audit-entries` (el nombre no coincide con el de la colección).
- Cualquier otro parámetro, incluido un `orgId`, se ignora: la organización sale solo de `ctx.user.orgId`.
- `action` acepta cualquier texto, no solo el catálogo: un registro antiguo puede tener una acción que ya no esté en él, y filtrar por una desconocida simplemente no encuentra nada.
- El filtro de entidad admite `entityType` y `entityId` por separado o juntos.
- `limit` y `offset` se llaman como los campos que ya devuelve `ScopedRepository.list`.

### 2. Validación con Zod, 400 antes de consultar

Un único esquema Zod valida los parámetros, y sirve también para el documento OpenAPI. Las fechas se aceptan solo en formato ISO 8601 **con zona horaria obligatoria** (`z.string().datetime({ offset: true })`) y se convierten a `Date`. Una regla adicional rechaza `from` posterior a `to`. Cualquier fallo lanza `ValidationError` con los campos inválidos, que `withApi` convierte en `problem+json` 400.

- **Alternativa descartada** (decidida con el equipo): aceptar también una fecha sin hora (`2026-12-31`). Introduce dos formatos y la duda de si `to` cubre el día entero y en qué zona. Con ISO 8601 completo no hay ambigüedad; el cliente construye la hora de fin que quiera.
- Los valores se reciben siempre como texto de la URL, así que no pueden contener operadores de Mongo (un `userId` con `{$ne: ""}` llega como texto literal).

### 3. Lectura: `listAudit` y orden por fecha en `ScopedRepository`

`src/services/audit.ts` incorpora `listAudit(ctx, query)`, que construye el filtro con solo los campos recibidos (`createdAt: { $gte, $lte }` para el rango) y llama a `ScopedRepository.list`. El repositorio ya añade el `orgId` del token.

Como `list` ordena por `_id`, se amplía con un tercer parámetro opcional `sort`, cuyo valor por defecto sigue siendo `{ _id: 1 }`. Así no cambia el comportamiento de ningún uso actual. La consulta de auditoría pasa `{ createdAt: -1, _id: -1 }`: la fecha como criterio y `_id` para desempatar registros con la misma fecha, de modo que las páginas no repitan ni salten registros.

- **Alternativa descartada:** consultar `audit_log` directamente con el driver. Rompería la regla de que el código de negocio no accede a las colecciones sin `ScopedRepository` y duplicaría la paginación (límite, desplazamiento y total).
- **Alternativa descartada:** que el cliente elija el orden con un parámetro. Más superficie para probar y documentar; el histórico solo se necesita del más reciente al más antiguo.

### 4. Un solo índice: `{ orgId: 1, createdAt: -1, _id: -1 }`

Decidido con el equipo: solo un índice general, no uno por filtro. Añade `_id` como tercer campo, algo más que «orgId + createdAt», porque la ordenación de la decisión 3 incluye `_id`: sin él, MongoDB tendría que ordenar en memoria cada consulta; con él, las páginas salen directamente del índice en orden.

- Cubre el listado y el rango de fechas, que se resuelven sobre el propio índice. Los filtros por usuario, acción y entidad se evalúan sobre los registros de la organización que recorre el índice.
- **Coste:** un solo índice en una colección que solo recibe escrituras, así que cada `recordAudit` escribe un índice más, no cuatro.
- **Alternativas descartadas** (decididas con el equipo): un índice por cada filtro (más escritura para consultas que quizá no se hagan) e incluir solo el de entidad (se prefiere empezar con uno y añadir si hace falta).
- **Consecuencia:** con mucho histórico, filtrar por una entidad rara recorre muchos registros de la organización y el RNF-12 podría no cumplirse. Se mide cuando exista volumen; añadir índices entonces es un cambio pequeño.
- Un test comprueba con `explain` que el listado usa el índice (`IXSCAN`) y no hace ordenación en memoria.

### 5. Creación perezosa de los índices

Una función `ensureAuditIndexes(db)` ejecuta `createIndex` y se llama al principio de `listAudit`. `createIndex` es idempotente, así que no importa que cada instancia del servicio lo intente. La promesa se memoriza por cliente y nombre de base de datos (`WeakMap<MongoClient, Map<string, Promise<void>>>`) para que solo se haga una vez por proceso. No se memoriza por objeto `Db` porque `client.db()` devuelve uno nuevo en cada llamada y la memoria nunca se reutilizaría.

- **Si la creación falla** (por ejemplo, Mongo no responde), no se memoriza el fallo para que se reintente en la siguiente consulta. La consulta continúa: se registra el error con `log.error`, y si Mongo está realmente caído, la propia consulta falla con su error habitual (500). Así un problema al crear el índice no impide consultar.
- **No se crean en `recordAudit`**: escribir no necesita el índice y añadiría latencia y un punto de fallo a cada acción auditada.
- **Alternativas descartadas** (decididas con el equipo): crearlos al arrancar con `instrumentation.ts` (mecanismo nuevo, y los tests no pasan por él) y un script de migración manual (hay que acordarse de ejecutarlo y el despliegue con Docker, B10, aún no existe).

### 6. Respuesta y OpenAPI

La respuesta es el `Page<AuditEntry>` de `ScopedRepository.list`: `{ items, total, limit, offset }`, con `items` como la lista de registros tal como se guardan (`_id`, `orgId`, `userId`, `action`, `entityType`, `entityId`, `correlationId`, `createdAt` y `details` si existe). `createdAt` sale como cadena ISO 8601.

El endpoint se registra en `src/lib/openapi/base.ts` (capacidad `base`) con el mismo esquema Zod de los parámetros, la respuesta 200, y los errores 400, 401 y 500. Es lo que exige el test guardián.

### 7. Documentación

La sección «Auditoría» de `docs/desarrollo/base.md` se amplía con cómo consultar el registro (parámetros, ejemplo de petición y respuesta) y con la decisión de los índices.

## Risks / Trade-offs

- [Filtrar por usuario, acción o entidad puede ser lento con mucho histórico] → Aceptado al elegir un solo índice. Se vigila al medir el RNF-12 y se añaden índices si hace falta.
- [Cualquier usuario autenticado de la organización ve toda la auditoría, incluidas acciones de otros usuarios] → Es provisional hasta acordar los roles con Identidad. Está recogido como acuerdo pendiente en `proposal.md`.
- [La primera consulta tras arrancar paga la creación del índice] → Es una operación única y rápida con la colección vacía o pequeña; con una colección grande, `createIndex` puede tardar. Se acepta para no introducir un mecanismo de arranque.
- [Ampliar `ScopedRepository.list` toca código compartido] → El parámetro nuevo es opcional y por defecto conserva el orden por `_id`. Los tests existentes de `ScopedRepository` cubren que no cambie.
- [Un `offset` muy grande es lento (`skip` recorre registros)] → Aceptado: la paginación por desplazamiento es la que ya usa `ScopedRepository` en todo el servicio.
