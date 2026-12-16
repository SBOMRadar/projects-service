# Design

## Context

Ver `proposal.md` para el motivo y el alcance, y `specs/base/spec.md` para los requisitos.

Estado actual: Next.js 16 usado solo como API (route handlers bajo `src/app/api/v1`), Vitest para tests, `src/lib/env.ts` con `requireEnv` para leer variables de entorno y un `health` de esqueleto. No hay conexión a MongoDB ni dependencias de JWT, OpenAPI o métricas. Las carpetas `src/domain`, `src/infrastructure` y `src/services` están vacías.

Restricciones: ningún secreto en el código (solo variables de entorno); el contrato del JWT con Identidad es provisional (`sub`, `org_id`, `roles`); los tests con base de datos usan `mongodb-memory-server`.

## Goals / Non-Goals

**Goals:**

- Una sola implementación de las reglas transversales que cualquier ruta futura reutilice sin repetirlas.
- Que saltarse esas reglas sea difícil y, si ocurre, un test lo detecte.
- Que cambiar el contrato del JWT cuando Identidad lo cierre afecte a un único punto del código.

**Non-Goals:**

- Autorización por rol: se añadirá cuando estén definidos los roles. B3 solo exige token válido y organización.
- Llamadas salientes con timeout, reintentos y circuit breaker (B6, #38).
- Registro de auditoría (B7, #39) y eventos (B4, #4).
- Endpoints de negocio reales: los aportan P1 y las siguientes issues.

## Decisions

### D1. Envoltorio `withApi` en cada route handler

Cada ruta exporta su handler envuelto con `withApi(handler, opciones)`. El envoltorio, por este orden: (1) obtiene o genera el identificador de correlación; (2) si la ruta no es pública, valida el JWT y construye el contexto con `userId` y `orgId`; (3) ejecuta el handler; (4) convierte cualquier error en `problem+json`; (5) registra las métricas de la petición; (6) devuelve `X-Correlation-Id` en la respuesta. Por defecto una ruta exige JWT y su handler recibe `ctx.user` (`userId`, `orgId`, `roles`); las rutas públicas se marcan con `{ public: true }` (en `routeHandlers`, para todos los métodos de la ruta) y su handler no tiene `ctx.user`: los tipos de TypeScript lo impiden. Tras autenticar, el logger de la petición añade `userId` y `orgId`. `OPTIONS` y la ruta comodín de rutas desconocidas son siempre públicos: `OPTIONS` solo devuelve `Allow` y los preflight de CORS no llevan token.

Para que los métodos no implementados de una ruta respondan 405 con el formato común (Next.js devolvería un 405 vacío), las rutas declaran sus handlers con `routeHandlers({ GET, POST… })`, que envuelve cada método con `withApi`, responde 405 con `Allow` a los demás y exporta `OPTIONS` con el `Allow` real. Las rutas desconocidas bajo `/api/v1` las captura una ruta comodín `[...path]` que responde 404 con el mismo formato.

Un test recorre los archivos `route.ts` y falla si alguno exporta un handler sin `withApi`, para que una ruta nueva no se quede sin autenticación por olvido.

Alternativas descartadas:

- **Middleware global de Next.js (`proxy`)**: se aplica a todo sin olvidos, pero es más difícil de testear, tiene limitaciones de runtime y no encaja con la conversión de errores ni con las métricas por ruta.
- **Mixto (middleware para JWT y envoltorio para el resto)**: dos mecanismos que mantener y entender, sin un beneficio claro para este alcance.

### D2. Validación de JWT con `jose` y clave pública en variable de entorno

Se valida con `jose` la firma, la expiración (obligatoria: un token sin `exp` se rechaza) y la presencia de `sub` y `org_id`; `roles` se lee si viene (lista de textos, vacía si falta o no es válida) y no se usa para autorizar. La clave pública y el algoritmo se leen de variables de entorno: `IDENTITY_JWT_PUBLIC_KEY` (PEM) y `IDENTITY_JWT_ALGORITHM` (por defecto RS256). Solo se acepta el algoritmo configurado, lo que descarta `none` y los cambios de algoritmo. Los claims se leen en una sola función, para que ajustar el contrato con Identidad no afecte al resto del código. Todos los fallos de validación producen el mismo 401 con un mensaje genérico, y la causa real viaja como `cause` del error para registrarla en el log sin exponerla. La clave se carga de forma perezosa y se guarda en caché tras el primer uso; si la configuración es incorrecta (variable ausente o clave inválida) se lanza un error normal, que acaba en un 500 genérico, no en un 401. Un 401 incluye la cabecera `WWW-Authenticate: Bearer`.

Alternativas descartadas:

- **Secreto compartido (HS256)**: más simple, pero quien conozca el secreto puede firmar tokens y Identidad y este servicio comparten un secreto que rotar a la vez.
- **JWKS por URL**: permite rotar claves sin tocar el servicio, pero añade una llamada saliente que requiere timeout y reintentos (B6). Se podrá adoptar más adelante sin cambiar el resto.
- **`jsonwebtoken`**: más antigua y con menos soporte de estándares actuales que `jose`.

### D3. Esquemas con Zod y documento OpenAPI generado con `zod-to-openapi`

Los datos de entrada se describen con esquemas Zod. De cada esquema se obtienen la validación de la petición (que alimenta el 400 de RNF-19), el tipo de TypeScript y la parte correspondiente del documento OpenAPI mediante `@asteasolutions/zod-to-openapi`. El documento (OpenAPI 3.1) se genera una vez por proceso y se sirve en `/api/v1/openapi.json`. Describe la seguridad con JWT (exigida por defecto; las rutas públicas la desactivan) y el esquema de error `problem+json`. Cada capacidad declara sus endpoints en un módulo propio (`src/lib/openapi/<capacidad>.ts`) que comparte los esquemas Zod con las rutas; `document.ts` los reúne sin importar los `route.ts`. Un test comprueba que las rutas de `src/app/api` y las del documento coinciden en ambos sentidos, y otro valida el documento con un validador de OpenAPI.

Alternativas descartadas:

- **OpenAPI escrito a mano**: es simple, pero se desincroniza del código con facilidad.
- **Anotaciones en comentarios**: poco beneficio sobre escribirlo a mano y sin validación en ejecución.

### D4. Métricas con `prom-client`

`withApi` registra un contador de peticiones (ruta, método y estado) y un histograma de duración. La ruta se etiqueta con su patrón (`/api/v1/projects/{id}`), no con la URL concreta, para no generar series ilimitadas: `withApi` lo deduce sustituyendo en la URL cada valor de los parámetros que entrega Next.js (comparando los valores decodificados). La ruta comodín de rutas desconocidas fija la etiqueta `unmatched`, porque cualquier URL inventada crearía una serie nueva. Las consultas a `/metrics` y a las rutas de salud no se miden (opción `metrics: false`), para que los totales reflejen solo el uso real. Además se activan las métricas por defecto de Node (CPU, memoria, bucle de eventos). El registro se guarda en `globalThis`, porque Next.js puede cargar un mismo módulo más de una vez y cada copia tendría su propio registro. `/api/v1/metrics` publica el registro en formato Prometheus.

Alternativa descartada: **OpenTelemetry**. Es más potente (trazas y logs), pero mucho más pesada. RNF-15 solo pide métricas para Prometheus.

### D5. Acceso a MongoDB con el driver oficial

Se usa el driver `mongodb`, con una conexión única reutilizada y creada de forma perezosa (patrón singleton, guardada para sobrevivir a las recargas en desarrollo). La URL y la base de datos vienen de `MONGODB_URI` y `MONGODB_DB`, y el tiempo máximo de espera del driver de `MONGODB_TIMEOUT_MS` (2000 ms por defecto), para que una base de datos caída falle pronto y no a los 30 s del driver. `/api/v1/health/ready` ejecuta una lista de comprobaciones de dependencias críticas (hoy solo el `ping` a MongoDB; añadir otra es añadir una entrada) y, si alguna falla, responde 503 `problem+json` que nombra la dependencia caída; el error real solo va al log. `/api/v1/health/live` no toca ninguna dependencia.

Alternativa descartada: **Mongoose**. Aporta esquemas y validación integrados, pero añade una capa de abstracción y hace menos explícito el filtro por organización. La validación la cubre Zod.

### D6. Aislamiento con repositorios acotados a la organización

El código que accede a MongoDB lo hace solo a través de repositorios que se crean con el `orgId` del token (`exampleRepository(ctx.orgId)`). El repositorio añade ese `orgId` a todo filtro de lectura, actualización y borrado, y a cada documento insertado. Pedir un recurso de otra organización no lo encuentra y el handler devuelve 404, indistinguible de un recurso inexistente. El `orgId` nunca se toma de la ruta, la query ni el cuerpo.

La clase `ScopedRepository<T>` (`src/infrastructure/scoped-repository.ts`) ofrece `findById`, `list`, `insert`, `update` y `delete`. Los documentos tienen `_id` de texto (UUID generado al insertar, de modo que un id mal formado simplemente no existe y da 404 sin validación extra) y `orgId`. `insert` y `update` ignoran cualquier `orgId` o `_id` recibido en los datos. `list` siempre es paginado (`limit` y `offset`, con un máximo de 100 y orden estable por `_id`) y devuelve el total. Cuando el recurso no se encuentra devuelven `null` o `false`; convertirlo en un 404 es cosa del handler.

Para probarlo, B3 incluye un recurso de ejemplo y su repositorio **solo en los tests**, con rutas de ejemplo que usan el JWT real y MongoDB en memoria, sin exponerlos en la API real. Las issues siguientes lo usan como plantilla.

Alternativa descartada: **filtrar a mano en cada consulta**. Un olvido de `orgId` en una sola consulta sería una fuga de datos entre organizaciones.

### D7. Logs estructurados con `pino`

El servicio escribe sus logs con `pino`, en JSON por la salida estándar y con el nivel tomado de `LOG_LEVEL` (por defecto `info`). `withApi` crea un logger hijo por petición con el `correlationId` y lo pone en el contexto (`ctx.log`), de modo que todas las líneas de una petición se pueden relacionar. Los errores inesperados (500) se registran con el error completo, que nunca se devuelve al cliente. La auditoría (B7) no usa este canal: se guarda en MongoDB como dato de negocio.

Alternativa descartada: **`console.error` con un módulo mínimo**. Sirve para una sola línea de log, pero no da niveles, campos comunes por petición ni redacción de datos sensibles, que se necesitarán a medida que crezca el servicio.

### D8. Errores `problem+json` y correlación

Se define una jerarquía de errores de aplicación (no encontrado, validación, no autenticado…) que `withApi` convierte a `application/problem+json` con `type`, `title`, `status`, `detail`, `instance` y la extensión `correlationId`. Un error no reconocido produce un 500 genérico y se registra en el log con su identificador de correlación, sin exponer su mensaje. Las rutas inexistentes bajo `/api/v1` y los métodos no permitidos pasan por el mismo formato.

El identificador de correlación válido es una cadena de hasta 128 caracteres alfanuméricos, guiones y guiones bajos. Si no cumple, se genera un UUID.

## Contratos con otros microservicios

- **Identidad (JWT):** el servicio asume `sub` (id del usuario), `org_id` y `roles`, firmados con una clave pública. Está aislado en un único punto (D2) para poder ajustarlo cuando se cierre el contrato. Falta acordar también el algoritmo y cómo se distribuye la clave.
- **Cabecera de correlación:** `X-Correlation-Id`. Debe usarse igual en los demás microservicios y en los eventos (B4), para poder seguir una operación entre ellos.
- **Formato de error:** `problem+json` con la extensión `correlationId`. Es la regla común del equipo (RNF-19), así que su forma debe coincidir en los demás microservicios.
- **API Gateway:** debe dejar sin JWT las rutas de salud y los webhooks, y no publicar `/api/v1/metrics` al exterior. `/api/v1/openapi.json` es público.

## Risks / Trade-offs

- [Una ruta nueva sin `withApi` queda sin autenticación] → test que recorre los `route.ts` y falla si alguno no está envuelto.
- [Contrato del JWT distinto al provisional] → los claims se leen en un único módulo; solo se toca ese y sus tests.
- [`/api/v1/metrics` expone información interna si el Gateway se configura mal] → acuerdo explícito con el Gateway; las métricas no incluyen datos de negocio ni de usuarios.
- [Dependencias nuevas (`jose`, `zod`, `zod-to-openapi`, `prom-client`, `mongodb`, `pino`)] → todas son habituales y estables; se fijan en `package.json` y se comprueban en CI.
- [Un fallo de MongoDB deja el servicio sin tráfico] → es intencionado: `ready` devuelve 503 y `live` sigue en 200 para que no haya reinicios inútiles.

## Open Questions

- Valor de `type` en `problem+json`: en B3 es siempre `about:blank`. Un catálogo común de tipos de error, acordado con el resto de equipos, se plantea en B9 (#41). No afecta a los specs ni a las tareas.
- Si Identidad usa finalmente un secreto compartido o JWKS, se ajustará D2 sin cambiar el resto.
