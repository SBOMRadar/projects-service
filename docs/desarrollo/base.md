# Base de la API

Guía para desarrollar sobre la base de la API (capacidad `base`). El comportamiento
exigido está en la spec ([`openspec/specs/base/spec.md`](../../openspec/specs/base/spec.md));
aquí solo se explica cómo usar lo que ya está construido.

## Índice

- [Visión general](#visión-general)
- [Crear una ruta](#crear-una-ruta)
- [Autenticación](#autenticación)
  - [Claves de Identidad (JWKS)](#claves-de-identidad-jwks)
  - [Permisos por rol](#permisos-por-rol)
  - [Probar en local con la Identidad simulada](#probar-en-local-con-la-identidad-simulada)
- [Devolver errores](#devolver-errores)
- [Llamadas a servicios externos](#llamadas-a-servicios-externos)
- [Métricas](#métricas)
  - [Métricas de los eventos](#métricas-de-los-eventos)
- [Documentar un endpoint (OpenAPI)](#documentar-un-endpoint-openapi)
- [Aislamiento por organización](#aislamiento-por-organización)
- [Auditoría](#auditoría)
  - [Consultar el registro](#consultar-el-registro)
- [MongoDB y salud](#mongodb-y-salud)
  - [Transacciones](#transacciones)
- [Logs](#logs)
- [GitHub App y webhooks](#github-app-y-webhooks)
  - [Registrar una app](#registrar-una-app)
  - [Configurar tu máquina](#configurar-tu-máquina)
  - [Recibir avisos en local](#recibir-avisos-en-local)
- [Eventos](#eventos)
  - [Arranque y apagado](#arranque-y-apagado)
  - [Publicación: el relay](#publicación-el-relay)
  - [Consumo](#consumo)
- [RabbitMQ](#rabbitmq)
- [Docker](#docker)
  - [Construir y ejecutar la imagen](#construir-y-ejecutar-la-imagen)
  - [docker compose](#docker-compose)
  - [Las claves de Identidad en docker compose](#las-claves-de-identidad-en-docker-compose)
  - [Salud del contenedor](#salud-del-contenedor)
  - [Parada](#parada)
  - [Integración continua](#integración-continua)
- [Variables de entorno](#variables-de-entorno)

## Visión general

```mermaid
flowchart LR
  Client([Cliente / API Gateway]) --> Routes
  subgraph App["Servicio (Next.js)"]
    Routes["Rutas /api/v1<br/>(routeHandlers)"] --> WithApi[withApi]
    WithApi --> Corr[correlation]
    WithApi --> Auth["auth + jwt"]
    WithApi --> Log["logger (pino)"]
    WithApi --> Metrics["metrics (prom-client)"]
    WithApi --> Problem["errors + problem"]
    Routes --> Repo[ScopedRepository]
    Routes --> Audit["recordAudit<br/>(auditoría)"]
    Audit --> Repo
    Routes --> Ready[readiness]
    Routes --> OpenAPI["openapi (Zod)"]
  end
  Identity[Identidad] -. "claves públicas (JWKS)" .-> Auth
  Repo --> Mongo[(MongoDB)]
  Ready --> Mongo
```

## Crear una ruta

Las rutas de `src/app/api` declaran sus handlers con `routeHandlers`, que envuelve cada
uno con `withApi` (correlación, autenticación, logs y errores `problem+json`) y responde
405 con el formato común a los métodos que la ruta no implementa. Un test
(`tests/guard/with-api.test.ts`) falla si algún `route.ts` exporta un handler sin
`withApi`.

```ts
// src/app/api/v1/things/route.ts
import { routeHandlers } from "@/lib/route-handlers";

export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = routeHandlers({
  GET: async (request, ctx) => {
    ctx.log.info("listing things"); // el log lleva ya correlationId, userId y orgId
    return Response.json({ items: [], org: ctx.user.orgId });
  },
  POST: async (request, ctx) => {
    // ...
  },
});
```

Exporta siempre los seis nombres, aunque la ruta no implemente todos los métodos: los
que no implementa responden 405 con `Allow`, y `OPTIONS` anuncia solo los reales. Si
exportases solo `GET`, Next.js respondería a un `POST` con un 405 vacío, sin el formato
común. `HEAD` lo atiende Next.js a partir de `GET`.

Para una ruta dinámica (`things/[id]/route.ts`), los parámetros llegan ya resueltos
en `ctx.params`:

```ts
export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = routeHandlers({
  GET: async (_request, ctx) => {
    const { id } = ctx.params;
    // ...
  },
});
```

Las rutas que no existen bajo `/api/v1` responden 404 con el formato común gracias a la
ruta comodín `src/app/api/v1/[...path]/route.ts`; las rutas reales tienen prioridad
sobre ella.

`ctx` contiene:

| Campo           | Qué es                                                                        |
| --------------- | ----------------------------------------------------------------------------- |
| `correlationId` | Identificador de correlación de la petición                                   |
| `params`        | Parámetros de la ruta dinámica (vacío si no hay)                              |
| `log`           | Logger (`pino`) que añade `correlationId` (y `userId` y `orgId`) a cada línea |
| `user`          | `{ userId, orgId, role }` del token. Solo en rutas protegidas                 |

`withApi` se encarga además de devolver `X-Correlation-Id` en la respuesta.

Así recorre una petición `withApi`:

```mermaid
sequenceDiagram
  participant C as Cliente
  participant W as withApi
  participant A as authenticate
  participant H as Handler
  participant P as toProblemResponse
  C->>W: petición
  W->>W: correlationId, logger, params
  alt ruta pública
    W->>H: handler(request, ctx)
  else ruta protegida
    W->>A: authenticate(request)
    A-->>W: user (userId, orgId, role)
    alt el rol no tiene el permiso del método
      W->>P: ForbiddenError (403)
      P-->>W: problem+json
    else tiene permiso, o el método no pide ninguno
      W->>H: handler(request, ctx con user)
    end
  end
  alt error
    H-->>W: lanza un error
    W->>P: toProblemResponse(error)
    P-->>W: problem+json
  else correcto
    H-->>W: Response
  end
  W->>W: métricas (salvo metrics: false)
  W-->>C: respuesta + X-Correlation-Id
```

## Autenticación

Toda ruta exige un JWT de Identidad (`Authorization: Bearer <token>`) salvo que se
declare pública; el handler de una ruta protegida recibe el usuario en `ctx.user`. Una
ruta pública se declara con la opción `{ public: true }`, que afecta a todos sus
métodos y quita `ctx.user` del contexto (el compilador impide usarlo):

```ts
export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = routeHandlers(
  { GET: () => Response.json({ status: "ok" }) },
  { public: true },
);
```

Son públicas por diseño la salud, las métricas, el documento OpenAPI y los webhooks;
`OPTIONS` y la ruta comodín de rutas desconocidas lo son siempre. Cualquier fallo del
token responde 401 con el mismo mensaje genérico y la cabecera `WWW-Authenticate: Bearer`;
el motivo real solo se escribe en el log a nivel `debug`.

No todo fallo es un 401. Si no tenemos la clave del token porque Identidad no responde, es
un 503; si el servicio está mal configurado (falta una variable), es un 500 que se registra
en el log.

```mermaid
flowchart TD
  R[Petición a ruta protegida] --> H{"¿Authorization: Bearer?"}
  H -- no --> E401["401 (WWW-Authenticate: Bearer)"]
  H -- sí --> V{"¿verifyAccessToken válido?"}
  V -- no --> E401
  V -- "Identidad caída y sin la clave" --> E503[503]
  V -- "falta configuración" --> E500["500 (se registra en el log)"]
  V -- sí --> U["ctx.user = userId, orgId, role"]
  E401 -. "motivo real solo en log debug" .-> L[(log)]
```

Las variables de entorno de la autenticación están en el apartado «Variables de entorno».
El token sigue el [contrato con Identidad](../contratos/identidad.md), que solo conocen
`src/lib/jwt.ts` y `src/lib/identity-keys.ts`: firma `RS256` con `kid`, `iss` igual a
`IDENTITY_JWT_ISSUER`, `aud` `sbom-radar`, `exp`, `sub` (usuario), `org` (organización) y
`org_role` (`OWNER`, `ADMIN`, `COMPLIANCE_OFFICER`, `DEVELOPER` o `VIEWER`). Si falta algo
o no coincide, es un 401.

Para los tests, `tests/helpers/identity.ts` simula a Identidad y firma tokens.

### Claves de Identidad (JWKS)

`src/lib/identity-keys.ts` obtiene las claves públicas de Identidad del JWKS
(`IDENTITY_JWKS_URL`) y entrega a `jwtVerify` la que corresponde al `kid` del token.

- Las claves se guardan en memoria. Se vuelven a pedir al validar un token si tienen más de
  10 minutos o si su `kid` no está entre ellas; no hay temporizador.
- Entre dos peticiones pasan al menos 30 segundos. Las peticiones simultáneas comparten la
  llamada.
- Se hacen con el [cliente de servicios externos](#llamadas-a-servicios-externos), con 2 s
  por intento y 1 reintento. Tiene circuit breaker, aunque con ese intervalo es raro que
  llegue a abrirse.
- Si Identidad no responde (o responde algo que no es un JWKS), se conservan las claves
  anteriores sin límite de tiempo. Sin la clave del token, la respuesta es 503.
- Una clave que Identidad deja de publicar deja de valer en 10 minutos como mucho, salvo
  que Identidad esté caída.

```mermaid
flowchart TD
  T[Token] --> K{"¿Trae kid?"}
  K -- no --> E401[401]
  K -- sí --> C{"¿kid en caché y claves<br/>de menos de 10 min?"}
  C -- sí --> OK[Verificar la firma]
  C -- no --> W{"¿Han pasado 30 s desde<br/>la última petición?"}
  W -- sí --> F["Pedir el JWKS: 2 s y 1 reintento<br/>(si falla, se conservan las claves)"]
  W -- no --> H
  F --> H{"¿kid en caché?"}
  H -- sí --> OK
  H -- no --> L{"¿Falló la última petición?"}
  L -- sí --> E503[503]
  L -- no --> E401
```

Qué pasa cuando Identidad cae:

```mermaid
sequenceDiagram
  participant A as API
  participant C as identity-keys
  participant I as Identidad
  A->>C: token con kid 1
  C->>I: GET JWKS
  I-->>C: claves (kid 1)
  C-->>A: clave 1
  Note over I: Identidad cae
  A->>C: token con kid 1, pasados 10 min
  C->>I: GET JWKS
  I--xC: sin respuesta
  C-->>A: clave 1 (la de la caché)
  A->>C: token con kid 2
  C-->>A: 503
  Note over I: Identidad vuelve
  A->>C: token con kid 2, pasados 30 s
  C->>I: GET JWKS
  I-->>C: claves (kid 1 y 2)
  C-->>A: clave 2
```

### Permisos por rol

La tabla de `src/lib/permissions.ts` dice qué roles tiene cada permiso; hoy solo
`audit:read` (`OWNER`, `ADMIN` y `COMPLIANCE_OFFICER`). La ruta declara el permiso de cada
método y `withApi` lo comprueba después de autenticar y antes del handler:

```ts
export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = routeHandlers(
  { GET: listThings, DELETE: deleteThing },
  { permissions: { DELETE: "thing:delete" } },
);
```

- **Un método sin permiso declarado admite cualquier rol**, también `VIEWER`. Al añadir un
  `POST`, `PUT`, `PATCH` o `DELETE`, mira el
  [cuadro de roles](../contratos/identidad.md#roles) y declara el suyo.
- Sin permiso, la respuesta es 403 con un mensaje genérico; qué permiso faltaba solo se
  escribe en el log a nivel `debug`.
- Para un permiso nuevo, añádelo a la tabla: TypeScript no deja declarar uno que no exista.
- `HEAD` usa el permiso de `GET`.

### Probar en local con la Identidad simulada

Mientras no conectemos con Identidad, `npm run identity` la simula. Con las variables de
`.env.example` en tu `.env.local`, en dos terminales:

```bash
npm run identity
npm run dev
```

El simulador publica el JWKS en el puerto 8081 e imprime un token de cada rol para las
organizaciones `org-a` y `org-b`, válido 8 horas. Úsalo en la cabecera:

```bash
curl -H "Authorization: Bearer <token>" http://localhost:3000/api/v1/audit-log
```

- Las claves se generan al arrancar y no se guardan: al reiniciarlo, los tokens anteriores
  dejan de valer e imprime otros.
- Si reinicias el simulador con el servicio en marcha, el primer token nuevo puede dar 401
  durante los 30 segundos del intervalo mínimo entre peticiones de claves.
- Las claves anteriores pueden seguir en la caché del servicio hasta 10 minutos.

## Devolver errores

No construyas la respuesta de error a mano: lanza un error de aplicación y `withApi`
lo convierte a `application/problem+json` (RFC 9457) con el identificador de
correlación.

```ts
import {
  ForbiddenError,
  MethodNotAllowedError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors";

throw new ForbiddenError(); // 403 (lo lanza withApi si falta el permiso)
throw new NotFoundError(); // 404
throw new ValidationError([{ field: "name", message: "Required" }]); // 400
throw new MethodNotAllowedError("DELETE", "GET, HEAD, OPTIONS"); // 405 (lo lanza routeHandlers)
```

También existen `UnauthenticatedError` (401, lo lanzan la autenticación y los webhooks),
`PayloadTooLargeError` (413, lo lanza `readBody`) y `ServiceUnavailableError` (503, lo lanza
`health/ready`).

```mermaid
flowchart LR
  T{{Error lanzado}} --> Q{"¿AppError?"}
  Q -- no --> E500["500 genérico<br/>+ log.error con el error completo"]
  Q -- sí --> S[Subclase]
  S --> V["ValidationError → 400 (+ errors)"]
  S --> U["UnauthenticatedError → 401 (+ WWW-Authenticate)"]
  S --> F["ForbiddenError → 403"]
  S --> N["NotFoundError → 404"]
  S --> M["MethodNotAllowedError → 405 (+ Allow)"]
  S --> SU["ServiceUnavailableError → 503"]
  S --> PL["PayloadTooLargeError → 413"]
  S --> UP["UpstreamError → 502, 504 o 503"]
  V & U & F & N & M & SU & PL & UP & E500 --> PR["application/problem+json<br/>con correlationId"]
```

Cualquier otro error (un `Error` normal, un fallo de MongoDB…) produce un 500 genérico
sin detalles internos, y se registra en el log con su error completo. Los errores
previsibles deben tener su propio error de aplicación para no acabar en un 500.

Las respuestas de error usan `type: "about:blank"`; un catálogo común de tipos entre
microservicios se plantea en la issue B9.

## Llamadas a servicios externos

Toda llamada a GitHub, GitLab o Identidad pasa por un cliente de
`@/infrastructure/http/client` (RNF-08). Se crea una vez por servicio y se usa como `fetch`:

```ts
import { createHttpClient } from "@/infrastructure/http/client";

const github = createHttpClient("github"); // 5 s y 2 reintentos; { timeoutMs, retries, ... }

const response = await github.fetch("https://api.github.com/repos/org/repo");
if (response.status === 404) throw new NotFoundError();
```

- El tiempo máximo cubre la respuesta entera. El cuerpo se lee dentro del intento, así que
  la respuesta llega ya en memoria: no sirve para descargas grandes.
- Las respuestas 2xx, 3xx y 4xx (salvo 429) se devuelven tal cual: quien llama las interpreta.
- El resto se lanza como `UpstreamError`, que `withApi` convierte solo. El `detail` nombra el
  servicio y nunca la URL, las credenciales ni la respuesta externa.
- Si quien llama cancela con su propia `signal`, recibe su motivo, no un error del servicio.

| Qué ha pasado                              | Error                      | Estado |
| ------------------------------------------ | -------------------------- | ------ |
| Respuesta 5xx o fallo de conexión          | `BadGatewayError`          | 502    |
| Se agota el tiempo                         | `GatewayTimeoutError`      | 504    |
| 429                                        | `UpstreamUnavailableError` | 503    |
| Circuito abierto                           | `CircuitOpenError`         | 503    |

**Reintentos.** Solo `GET` y `HEAD`, ante un fallo de conexión, un timeout o un 5xx: 2 por
defecto. Antes de cada uno se espera entre la mitad y el total de 0,5 s y 1 s (el doble cada
vez), para que las peticiones no reintenten a la vez. Una escritura que se pueda repetir sin
duplicar nada lo declara:

```ts
await github.fetch(url, { method: "POST", body, safeToRetry: true });
```

Con los valores por defecto, una llamada puede tardar unos 16 s antes de fallar (35 s con 429). Si quien
llama cancela durante una espera, esta termina y no se hace el siguiente intento.

**Límite de peticiones (429).** Si la respuesta trae `Retry-After` (segundos o fecha) y no
pasa de 10 s (`maxRetryAfterMs`), se espera justo eso y se reintenta, dentro del mismo número
de reintentos y solo en las llamadas que se pueden repetir. Si pide más, falta la cabecera o
no se entiende, se falla al momento. El 503 reenvía `Retry-After` cuando se conoce.

**Circuit breaker.** Cada servicio tiene un circuito, compartido por sus clientes. Cuenta
cada intento, reintentos incluidos, y son fallo los errores de conexión, los timeouts y los
5xx; un 4xx o un 429 no. Abierto, no se llama al servicio: 503 con `Retry-After` y sin
reintentos. Los umbrales se cambian con `{ circuit: { ... } }`. El estado está en memoria,
así que cada instancia del servicio tiene el suyo.

```mermaid
stateDiagram-v2
  [*] --> Cerrado
  Cerrado --> Abierto: más del 50 % de fallos en 60 s (mín. 5 intentos)
  Abierto --> Prueba: llega una llamada pasados 30 s
  Prueba --> Cerrado: el intento responde
  Prueba --> Abierto: el intento falla
```

## Métricas

`withApi` mide cada petición con `prom-client`: un contador `http_requests_total` y un
histograma `http_request_duration_seconds`, con las etiquetas `route`, `method` y
`status`. Prometheus las lee en `/api/v1/metrics`, junto con las métricas por defecto de
Node (CPU, memoria, bucle de eventos).

- **`route` es el patrón, no la URL:** `/api/v1/projects/{id}`, deducido de los parámetros
  de la ruta. No hace falta declarar nada en una ruta nueva. Si una ruta recibe parámetros
  de varios segmentos (`[...path]`), declara su etiqueta con la opción `route`; el
  comodín de rutas desconocidas usa `unmatched`. Sin esto, cada URL distinta crearía una
  serie nueva en Prometheus.
- **Las rutas de operación no se miden:** `/metrics` y la salud usan
  `{ public: true, metrics: false }` para que las cifras reflejen solo el uso real.
- `audit_record_failures_total{reason}` cuenta los registros de auditoría que no se guardaron (ver «Auditoría»).
- El registro vive en `globalThis` (`src/lib/metrics.ts`): no lo crees en otro sitio.
- `/api/v1/metrics` es público en la aplicación; el API Gateway no debe publicarlo al
  exterior.

Las llamadas a servicios externos añaden, con la etiqueta `service`:

| Métrica                   | Qué cuenta                                                  |
| ------------------------- | ----------------------------------------------------------- |
| `upstream_attempts_total` | Intentos por `outcome`: `ok`, `error`, `timeout`, `rate_limited` |
| `upstream_retries_total`  | Reintentos                                                  |
| `upstream_circuit_state`  | Estado del circuito: 0 cerrado, 1 a prueba, 2 abierto       |

### Métricas de los eventos

| Métrica                  | Qué cuenta                                                        |
| ------------------------ | ----------------------------------------------------------------- |
| `events_pending`         | Eventos del outbox sin publicar, contados al consultar            |
| `events_published_total` | Publicaciones por `result`: `ok`, `failed`                        |
| `events_consumed_total`  | Consumos por `result`: `processed`, `repeated`, `failed` (se reintentará) y `dead_letter` |

Si MongoDB no responde, `/metrics` contesta igual, sin `events_pending`. Con varias copias, todas
informan del mismo número de pendientes: no hay que sumarlos.

En el log quedan las publicaciones fallidas, cada intento de consumo fallido y los envíos a la
DLQ, con `eventId`, `type` y `correlationId`. De un error del handler se escribe **solo su tipo y
código** (`MongoServerError 11000`), nunca el mensaje ni `data`: podrían llevar datos del evento.
Para investigarlo, el evento está en la DLQ.

## Documentar un endpoint (OpenAPI)

El documento se sirve en `GET /api/v1/openapi.json` (público) y se genera con
`@asteasolutions/zod-to-openapi` a partir de los esquemas Zod. Cada capacidad declara sus
endpoints en un módulo propio, `src/lib/openapi/<capacidad>.ts`, y lo importa
`src/lib/openapi/document.ts`:

```ts
// src/lib/openapi/projects.ts
import { z } from "zod";
import { internalError, problemResponse, registry, successHeaders, unauthorized } from "./registry";

export const ProjectSchema = z.object({ _id: z.string(), name: z.string() }).openapi("Project");

registry.registerPath({
  method: "get",
  path: "/api/v1/projects/{id}",
  summary: "Consulta un proyecto",
  tags: ["Proyectos"],
  request: { params: z.object({ id: z.string() }) },
  responses: {
    200: {
      description: "El proyecto",
      headers: successHeaders,
      content: { "application/json": { schema: ProjectSchema } },
    },
    401: unauthorized,
    404: problemResponse("El proyecto no existe o es de otra organización"),
    500: internalError,
  },
});
```

- El esquema Zod es la fuente única: la ruta lo usa para validar la petición y el documento
  para describirla. No dupliques la forma de los datos a mano.
- Por defecto una operación exige el JWT. Una ruta pública pone `security: []`.
- Las respuestas de error usan `problemResponse(...)`, que referencia el esquema `Problem`.
  Las comunes ya están en `registry.ts`: `unauthorized`, `internalError`, `forbidden` (rutas
  con permiso) e `identityUnavailable` (503 de cualquier ruta protegida).
- Un test (`tests/guard/openapi.test.ts`) falla si una ruta de `src/app/api` no está en el
  documento, o al revés. La ruta comodín de rutas desconocidas es la única excepción.

## Aislamiento por organización

Un usuario solo ve los datos de su organización, y pedir un recurso de otra devuelve 404.
Para garantizarlo, **el código de negocio no accede a las colecciones directamente**: usa
un `ScopedRepository`, que se crea con el `orgId` del token y lo añade a toda lectura,
actualización, borrado e inserción.

```ts
// src/app/api/v1/projects/[id]/route.ts
export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = routeHandlers({
  GET: async (_request, ctx) => {
    const repo = new ScopedRepository<ProjectDoc>(
      (await getDb()).collection("projects"),
      ctx.user.orgId, // la organización sale siempre del token, nunca de la petición
    );
    const project = await repo.findById(ctx.params.id as string);
    if (!project) throw new NotFoundError(); // otra organización o inexistente: lo mismo
    return Response.json(project);
  },
});
```

Reglas:

- El `orgId` viene de `ctx.user.orgId`. Ignora cualquier organización que llegue en la ruta,
  la query o el cuerpo.
- Una entidad nueva define su documento extendiendo `OrgOwned` (`_id: string` y `orgId`).
  El `_id` es un UUID de texto que genera `insert`; un id mal formado no existe y da 404.
- `findById`, `update` y `delete` devuelven `null` o `false` si no encuentran el recurso:
  conviértelo tú en `NotFoundError`.
- `list` siempre pagina: exige `limit` y `offset`, limita el tamaño a 100 y devuelve
  `{ items, total, limit, offset }`. Cómo se reciben esos parámetros en la query y cómo se
  presenta la respuesta lo decide cada endpoint. Ordena por `_id`; un tercer parámetro
  `sort` permite otro orden, y entonces `_id` debe ser el último criterio para que las
  páginas sean estables.
- `insert` y `update` ignoran un `orgId` o `_id` recibidos en los datos: no se puede
  cambiar la organización de un recurso.

Qué ocurre al pedir un recurso, y cómo se relacionan el repositorio y los documentos:

```mermaid
sequenceDiagram
  participant H as Handler
  participant R as ScopedRepository
  participant DB as MongoDB
  H->>R: new ScopedRepository(colección, ctx.user.orgId)
  H->>R: findById(id)
  R->>DB: findOne({ $and: [{ _id: id }, { orgId }] })
  alt es de otra organización o no existe
    DB-->>R: null
    R-->>H: null
    H->>H: throw NotFoundError (404)
  else es de mi organización
    DB-->>R: documento
    R-->>H: documento
  end
```

```mermaid
classDiagram
  class OrgOwned {
    +string _id
    +string orgId
  }
  class ScopedRepository~T~ {
    -Collection collection
    -string orgId
    +findById(id) T|null
    +list(page, filter, sort) Page~T~
    +insert(data) T
    +update(id, changes) T|null
    +delete(id) boolean
  }
  ScopedRepository ..> OrgOwned : T extiende
```

`tests/helpers/example-resource.ts` y `tests/isolation/` son la plantilla: un recurso de
ejemplo con rutas que usan el JWT real y MongoDB en memoria. Al crear una entidad real,
copia esos tests con ella.

## Auditoría

Para dejar constancia de una acción importante (vincular o desvincular un repositorio, un
borrado, el fin de soporte…) usa `recordAudit` de `@/services/audit`. Es la única forma de
registrar: ninguna issue define su propio formato. Cada registro se guarda en la colección
`audit_log` con quién lo hizo (`userId`, el `sub` del token), su organización, la acción,
el tipo y el id de la entidad, la fecha y el id de correlación.

```ts
// Dentro de un handler de src/app/api, después de que la acción se haya realizado
await recordAudit(ctx, {
  action: "repository.unlinked",
  entityType: "repository",
  entityId: repo._id,
});
```

Reglas:

- `userId`, `orgId` y `correlationId` salen del `ctx` de `withApi`; no se pasan. Por eso
  `recordAudit` solo sirve dentro de una petición autenticada. Un dato de más en la
  entrada, como un `orgId`, se ignora.
- La acción tiene que estar en el catálogo `AUDIT_ACTIONS` (`src/services/audit.ts`), con el
  formato `entidad.verbo`. Está vacío: **añade ahí las acciones de tu issue** y TypeScript
  dejará de aceptar cualquier otra. En ejecución también se comprueba, y una acción ajena
  no se guarda.
- `details` es opcional (un objeto) y sirve para guardar información adicional. El servicio
  no guarda por sí mismo el valor anterior y posterior del cambio.
- Espera la llamada con `await`. **Nunca lanza**: si el guardado falla, la acción auditada
  continúa. El fallo se escribe en el log (`Audit record not saved`) y se cuenta en la
  métrica `audit_record_failures_total{reason}`, con `write_error` (no se pudo guardar) o
  `invalid_action` (acción fuera del catálogo). Es la métrica sobre la que alertar de
  registros perdidos.
- Para leer los registros, ver «Consultar el registro» más abajo.
- En los tests, `createAuditRecorder(acciones, getDatabase)` crea un registrador con un
  catálogo y una base de datos de prueba (ver `src/services/audit.test.ts`).

Qué hace `recordAudit` cuando se le llama:

```mermaid
flowchart TD
  Start(["recordAudit(ctx, entrada)"]) --> Known{"¿La acción está<br/>en AUDIT_ACTIONS?"}
  Known -- no --> Fail
  Known -- sí --> Repo["ScopedRepository sobre audit_log<br/>con ctx.user.orgId"]
  Repo --> Insert["insert: userId, action, entityType, entityId,<br/>correlationId, createdAt y details"]
  Insert -- error --> Fail["reportFailure:<br/>suma audit_record_failures_total<br/>y escribe ctx.log.error"]
  Insert -- guardado --> End
  Fail --> End(["Termina sin lanzar:<br/>la acción auditada continúa"])
```

Cómo encaja con el resto de la base:

```mermaid
flowchart LR
  Handler["Handler<br/>(withApi)"] -- "ctx: user, correlationId, log" --> Record["recordAudit<br/>src/services/audit.ts"]
  Catalog["AUDIT_ACTIONS<br/>(catálogo)"] --> Record
  Record --> Repo[ScopedRepository]
  Repo --> Coll[("audit_log<br/>MongoDB")]
  Record -. "si falla" .-> Metric["métrica<br/>audit_record_failures_total"]
  Record -. "si falla" .-> Log["ctx.log"]
  Route["GET /api/v1/audit-log"] --> List["listAudit<br/>+ parseAuditQuery"]
  List --> Repo
  List -. "primera consulta" .-> Index["ensureAuditIndexes"]
  Index -.-> Coll
```

### Consultar el registro

`GET /api/v1/audit-log` devuelve el registro de auditoría de la organización del token,
del más reciente al más antiguo y siempre paginado. Solo lo consultan los roles con el
permiso `audit:read` (`OWNER`, `ADMIN` y `COMPLIANCE_OFFICER`); el resto recibe 403. La
organización sale del token: una `orgId` en la URL se ignora, y filtrar por un usuario o una
entidad que solo existe en otra organización devuelve una lista vacía, igual que un filtro
sin coincidencias.

Todos los parámetros son opcionales. Los filtros se combinan con «y» y los desconocidos se
ignoran:

| Parámetro    | Qué filtra o controla                 | Regla                                               |
| ------------ | ------------------------------------- | --------------------------------------------------- |
| `userId`     | Usuario que hizo la acción (`sub`)    | Texto de 1 a 256 caracteres                         |
| `action`     | Acción                                | Texto de 1 a 256 caracteres; no solo las del catálogo |
| `entityType` | Tipo de entidad                       | Texto de 1 a 256 caracteres                         |
| `entityId`   | Id de la entidad                      | Texto de 1 a 256 caracteres                         |
| `from`       | Desde esta fecha, inclusive           | ISO 8601 **con zona horaria**: `2026-12-01T00:00:00Z` |
| `to`         | Hasta esta fecha, inclusive           | Igual que `from`; no puede ser anterior a `from`    |
| `limit`      | Tamaño de página                      | Entero de 1 a 100; 20 por defecto                   |
| `offset`     | Desplazamiento                        | Entero ≥ 0; 0 por defecto                           |

Un parámetro mal formado (una fecha sin zona horaria o sin hora, un rango invertido, un
tamaño fuera de 1 a 100…) responde 400 `problem+json`, con los campos inválidos en `errors`.
`entityType` y `entityId` se pueden usar juntos o por separado.

```
GET /api/v1/audit-log?entityType=repository&from=2026-12-01T00:00:00Z&limit=2
Authorization: Bearer <jwt>
```

```json
{
  "items": [
    {
      "_id": "6f1c…",
      "orgId": "org-a",
      "userId": "user-2",
      "action": "repository.unlinked",
      "entityType": "repository",
      "entityId": "r1",
      "correlationId": "abc-123",
      "createdAt": "2026-12-02T10:00:00.000Z"
    }
  ],
  "total": 1,
  "limit": 2,
  "offset": 0
}
```

`total` cuenta todos los registros que cumplen la consulta, no solo los de la página. Un
registro puede llevar además `details`, si quien lo creó lo indicó.

Cómo funciona por dentro:

- **Lectura:** `listAudit` (`src/services/audit.ts`) usa `ScopedRepository.list`, así que el
  aislamiento por organización es el de siempre. Se ordena por `{ createdAt: -1, _id: -1 }`:
  el `_id` desempata registros con la misma fecha para que las páginas no repitan ni salten
  ninguno. `list` acepta un `sort` opcional (por defecto, por `_id`); quien lo use debe
  incluir `_id` como último criterio.
- **Validación:** `parseAuditQuery` (`src/services/audit-query.ts`) valida los parámetros con
  un esquema Zod, que es también el que describe el endpoint en OpenAPI.
- **Índice:** la colección tiene un único índice, `{ orgId: 1, createdAt: -1, _id: -1 }`,
  que sirve el listado y el rango de fechas directamente en ese orden. Los filtros por
  usuario, acción y entidad se evalúan sobre los registros de la organización que recorre
  ese índice: con mucho histórico podrían ser lentos, y entonces habría que añadir índices.
- **Creación del índice:** `ensureAuditIndexes` lo crea de forma perezosa, en la primera
  consulta tras arrancar y una sola vez por proceso (`createIndex` es idempotente). Si no se
  puede crear, se registra el error y la consulta sigue. Escribir con `recordAudit` no
  necesita el índice y no lo crea.

## MongoDB y salud

Para acceder a la base de datos usa `getDb()` de `@/infrastructure/mongo`: abre la
conexión la primera vez y la reutiliza (vive en `globalThis`). Las variables son
`MONGODB_URI`, `MONGODB_DB` y `MONGODB_TIMEOUT_MS` (milisegundos que el driver espera a
que MongoDB responda; 2000 por defecto, para fallar pronto si cae).

### Transacciones

Cuando varias escrituras deban guardarse todas o ninguna, usa `withTransaction`:

```ts
await withTransaction(async (session) => {
  await versions.insertOne(version, { session });
  await audit.insertOne(entry, { session });
});
```

- **Pasa la `session` a cada operación.** La que no la reciba se ejecuta fuera de la
  transacción, sin dar ningún error.
- El driver puede **repetir la función** ante un fallo pasajero: dentro, solo operaciones de
  base de datos, nada de llamadas a otros servicios.
- MongoDB solo admite transacciones en un **replica set**. El compose arranca uno de un solo
  nodo, e inicia el replica set desde el `healthcheck` la primera vez. Los datos que ya
  tuvieras se conservan.
- Desde tu máquina, `MONGODB_URI` necesita `?directConnection=true`: el nodo se anuncia como
  `mongo:27017`, un nombre que solo existe dentro del compose.

- `GET /api/v1/health/live`: el proceso responde. No toca ninguna dependencia, así que
  un fallo externo no provoca reinicios inútiles.
- `GET /api/v1/health/ready`: el servicio puede atender peticiones. Ejecuta las
  comprobaciones de `src/infrastructure/readiness.ts` (hoy, un `ping` a MongoDB) y
  responde 503 `problem+json` si alguna falla, nombrando la dependencia. El error real
  solo se escribe en el log.

Para vigilar otra dependencia crítica, añade una entrada a `readinessChecks`. No añadas
dependencias opcionales (un servicio externo con circuit breaker): si cayera, el servicio
dejaría de recibir tráfico sin necesidad.

Los tests con base de datos usan `mongodb-memory-server`. La primera ejecución descarga
el binario de `mongod`, que queda en caché. Arráncala con `startMongo()` o, si usas transacciones,
con `startMongoReplSet()` (`src/infrastructure/testing/mongo.ts`): dan a `mongod` 60 s para
arrancar en vez de 10.

## Logs

Se escriben con `pino` en JSON por la salida estándar. El nivel se controla con la
variable de entorno `LOG_LEVEL` (`info` por defecto; en los tests es `silent`). Dentro
de un handler usa `ctx.log`; fuera de una petición, `logger` de `@/lib/logger`.

El código que no recibe `ctx` obtiene el id de correlación de la petición en curso con
`currentCorrelationId()` (`@/lib/request-context`, sobre `AsyncLocalStorage`).

El cliente de servicios externos escribe con el campo `service`: `warn` en cada intento
fallido y al abrirse un circuito, `info` al pasar a prueba y al cerrarse, y `debug` en cada
reintento. Nunca registra la URL, las cabeceras ni mensajes de error, solo el motivo (estado
HTTP, código de red o tipo de error).

## GitHub App y webhooks

SBOM Radar se conecta con GitHub mediante una GitHub App, que avisa al servicio (webhook)
de los `push` y las releases. En desarrollo usamos una app compartida, `sbom-radar-dev`,
registrada en la organización SBOMRadar; la de producción será otra, con su propia clave y
secreto, y se creará cuando haya un despliegue. El servicio todavía solo recibe los avisos:
los verifica y los registra.

### Registrar una app

En <https://github.com/organizations/SBOMRadar/settings/apps/new>:

| Campo | Valor |
| --- | --- |
| GitHub App name | Un nombre libre en todo GitHub |
| Homepage URL | La URL del repositorio |
| Webhook URL | Un canal nuevo de <https://smee.io/new> (en producción, la URL del servicio) |
| Webhook secret | `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| Repository permissions → Contents | Read-only (incluye las releases) |
| Subscribe to events | Push y Release |
| Where can this app be installed? | Only on this account |

Después, en la página de la app: apunta el **App ID**, pulsa **Generate a private key** (se
descarga un `.pem`) y en **Install App** instálala en la organización, solo en
`demo-repository` para las pruebas.

### Configurar tu máquina

Si la app ya existe, no la registres otra vez: pide el secreto y la URL del canal por un
canal privado y genera tu propia clave privada (hay que ser owner de la organización o
*app manager* de la app). Copia `.env.example` a `.env.local` y rellena `GITHUB_APP_ID`,
`GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET` y `SMEE_URL`. La clave va en una línea,
con los saltos como `\n`; este comando la imprime así, con las comillas:

```bash
node -e "console.log(JSON.stringify(require('fs').readFileSync(process.argv[1],'utf8')))" ruta/a/la-clave.pem
```

El `.pem`, el secreto y la URL del canal no se suben al repositorio ni se publican: con la
URL cualquiera puede leer los avisos.

### Recibir avisos en local

GitHub no puede llamar a `localhost`, así que [smee.io](https://smee.io) recibe los avisos y
`smee-client` los reenvía a tu máquina. En dos terminales:

```bash
npm run dev
npm run webhooks
```

Para probarlo, haz un `push` a `demo-repository`: `npm run webhooks` muestra
`POST …/api/v1/webhooks/github - 202` y `npm run dev` escribe `GitHub webhook received`.
Para repetir un aviso sin tocar el repositorio, usa *Redeliver* en la pestaña *Advanced* de
la app. Como el canal es compartido, también verás los avisos que provoque la otra persona.

```mermaid
sequenceDiagram
  participant G as GitHub
  participant S as smee.io
  participant C as npm run webhooks
  participant W as /api/v1/webhooks/github
  G->>S: aviso firmado (X-Hub-Signature-256)
  S-->>C: lo entrega por una conexión abierta
  C->>W: POST con las mismas cabeceras
  alt cuerpo de más de 25 MB
    W-->>C: 413
  else firma ausente o incorrecta
    W-->>C: 401
  else firma válida
    W->>W: registra evento, entrega, acción y repositorio
    W-->>C: 202
  end
```

En producción no hay smee: GitHub llama directamente al servicio.

Si un aviso responde 401, comprueba que `GITHUB_WEBHOOK_SECRET` es el mismo que el de la
app; si responde 500, que la variable está en `.env.local`. `smee-client` vuelve a
serializar el JSON antes de reenviarlo, así que un 401 con el secreto correcto podría venir
de ahí.

## Eventos

Para avisar de algo a otros microservicios no se publica directamente en el bus: el evento se
**registra** en la colección `outbox`, en la misma transacción que el cambio que lo provoca, y
se publica después (patrón *outbox*). Así no se pierde aunque el bus esté caído.

```ts
await withTransaction(async (session) => {
  await versions.insertOne(version, { session });
  await recordEvent(session, { type: "version.created", data: { versionId: version._id } });
});
```

`recordEvent` (`@/infrastructure/events/outbox`) solo pide el `type` y los datos, y lanza si la
sesión no tiene una transacción abierta. El sobre CloudEvents 1.0 se completa solo:

| Atributo        | Valor                                                             |
| --------------- | ----------------------------------------------------------------- |
| `specversion`   | `1.0`                                                             |
| `id`            | UUID nuevo; es también el `_id` del documento                     |
| `source`        | `projects-service`                                                |
| `type`          | El que indiques; será la routing key                              |
| `time`          | Momento del registro                                              |
| `correlationid` | El de la petición en curso; fuera de una, uno nuevo               |
| `data`          | Los datos que indiques                                            |

Cada documento del outbox guarda el sobre en `event`, tal y como se enviará, y aparte
`createdAt` y `publishedAt` (ausente mientras está pendiente), que no salen del servicio.

### Arranque y apagado

Al arrancar el servidor, [`src/instrumentation.ts`](../../src/instrumentation.ts) llama a
`startEvents`, que pone en marcha el relay y el consumidor sobre una misma conexión. El código de
negocio no tiene que arrancar nada: registra eventos con `recordEvent` y añade handlers a
`eventHandlers`.

- Sin `RABBITMQ_URL` (o si no es una URL `amqp`) se avisa en el log y no arrancan: la API
  funciona y los eventos quedan pendientes en el outbox.
- Con el bus caído, la API arranca igual, `ready` responde 200 y se sigue reintentando.
- Al apagar se intenta parar en orden, **sin garantías**: Next puede terminar el proceso antes.
  No se pierde nada: lo que no se confirmó se vuelve a publicar o a entregar.

### Publicación: el relay

El **relay** (`createRelay`, en `@/infrastructure/events/relay`) lleva los pendientes del outbox
al bus. No hay que llamarlo desde el código de negocio: basta con `recordEvent`.

```ts
const relay = createRelay();
const bus = await startBus({ url, setups: [relay.setup] });
// al apagar: await relay.stop(); await bus.close();
```

- Cada **3 s** (contados desde que acaba la vuelta anterior) publica los pendientes, del más
  antiguo al más reciente, como mensajes persistentes con el `type` de routing key.
- Solo marca un evento como publicado cuando el bus **lo confirma** (espera hasta 5 s).
- Si un envío falla, ese evento sigue pendiente y **se continúa con los demás**: no se garantiza
  el orden. Se reenvía con el mismo `id`, así que un consumidor puede recibirlo repetido.
- Sin conexión no intenta nada; los eventos esperan en el outbox.
- Los publicados se **borran solos al cabo de un día** (índice TTL). Los pendientes no caducan.
- Si ninguna cola está enlazada a ese `type`, el bus lo confirma y **lo descarta**.

Recorrido de un evento al publicarse:

```mermaid
sequenceDiagram
    participant N as Código de negocio
    participant M as MongoDB
    participant R as Relay
    participant B as RabbitMQ<br/>(sbom-radar.events)

    N->>M: cambio + recordEvent (misma transacción)
    Note over M: el evento queda pendiente en outbox

    loop cada 3 s, si hay conexión
        R->>M: leer los pendientes, del más antiguo al más reciente
        M-->>R: eventos
        R->>B: publicar (routing key = type)
        alt el bus confirma
            B-->>R: recibido
            R->>M: marcar como publicado (se borra al día)
        else no confirma en 5 s o rechaza
            Note over R,M: sigue pendiente y se continúa con los demás
        end
    end
```

### Consumo

Para reaccionar a un evento de otro servicio se escribe un **handler** y se añade a la lista del
consumidor (`createConsumer`, en `@/infrastructure/events/consumer`), con su `type`:

```ts
const borrarOrganizacion: EventHandler = async (event, session) => {
  await organizaciones.deleteOne(filtro, { session }); // siempre con la sesión
};

const consumer = createConsumer({
  handlers: { "organization.deleted": borrarOrganizacion },
});
const bus = await startBus({ url, setups: [consumer.setup] });
// al apagar: await consumer.stop(); await bus.close();
```

- Declara la cola `projects.events` y su `projects.events.dlq` (quorum, durables) y enlaza la
  primera con el exchange una vez por cada `type` de la lista.
- Procesa **de uno en uno** y retira el mensaje cuando el handler termina bien.
- **Un evento repetido no se aplica dos veces.** Se identifica por `source` + `id` y se marca en
  `processed_events` en la misma transacción que los cambios del handler. Las marcas caducan a
  las **24 horas**.
- Por eso el handler debe usar la `session` en **todo** lo que escriba en MongoDB: lo que escriba
  sin ella no se deshace si falla. Puede ejecutarse más de una vez (reintento de la transacción),
  y lo que haga fuera de MongoDB, como llamar a otro servicio, debe ser idempotente.
- El handler se ejecuta con el `correlationid` del evento; si falta o no es válido, con uno nuevo.
  Su `data` llega sin validar: es cosa del handler.
- Van **directos a la DLQ** los mensajes que no son un CloudEvents 1.0 en JSON y los de un
  `type` sin handler.
- Si el handler **falla**, el evento se intenta **5 veces** en total, esperando 5, 10, 15 y 20 s;
  después va a la DLQ. Mientras espera, se procesan los siguientes. La cuenta la lleva RabbitMQ,
  así que sobrevive a un reinicio.
- Si MongoDB está caído más de unos **50 s**, los eventos agotan sus intentos y van a la DLQ
  aunque sean correctos. Se devuelven a la cola desde el panel de RabbitMQ.
- Cambiar los argumentos de una cola ya creada da error: hay que borrarla y volver a arrancar.
- Quitar un `type` de la lista **no borra su binding**: hay que quitarlo en RabbitMQ.

La lista está en `src/infrastructure/events/handlers.ts`; todavía no hay ningún handler.

Recorrido de un evento al consumirse:

```mermaid
flowchart TD
    E["Exchange sbom-radar.events"] -->|binding por cada type con handler| Q["Cola projects.events"]
    Q --> V{"¿CloudEvent válido<br/>y type con handler?"}
    V -->|no| D["Cola projects.events.dlq"]
    V -->|sí| R{"Abre la transacción:<br/>¿source + id ya procesado?"}
    R -->|sí| A["Se retira de la cola"]
    R -->|no| H["En la misma transacción:<br/>marca + handler"]
    H -->|termina bien| A
    H -->|falla: no se guarda nada| I{"¿Era el quinto intento?"}
    I -->|no| W["Espera 5, 10, 15 o 20 s"]
    W --> Q
    I -->|sí| D
```

## RabbitMQ

Es el bus de eventos, compartido por todos los microservicios. En local lo levanta el compose
(versión 4.3, la mínima que necesitamos):

```bash
docker compose up -d rabbitmq
```

- El servicio se conecta con `RABBITMQ_URL`; en local, `amqp://guest:guest@localhost:5672`.
- **Panel web:** <http://localhost:15672>, con usuario y contraseña `guest`. Muestra los
  exchanges, las colas, sus bindings y los mensajes pendientes.
- Los datos se guardan en el volumen `rabbitmq_data`.

Para hablar con el bus usamos `amqplib`, a través de `startBus`
(`@/infrastructure/events/bus`):

```ts
const bus = await startBus({ url, setups: [prepararRelay, prepararConsumidor] });
```

- **No espera a que el bus responda.** Con él caído sigue reintentando en segundo plano (1 s al
  principio, doblando hasta 30 s), y el servicio funciona igual.
- Usa la **recuperación integrada de `amqplib`**. Tras cada conexión y reconexión declara el
  exchange `sbom-radar.events` (topic, durable) y después ejecuta los `setups` en orden.
- Cada `setup` recibe la conexión y prepara lo suyo (canales, colas, consumidor). Sus canales
  deben escuchar el evento `error`, o Node detiene el proceso.
- `bus.isConnected()` dice si hay conexión y `bus.close()` la cierra y deja de reintentar.
- **Los tests del bus necesitan Docker en marcha:** cada archivo arranca su propio RabbitMQ con
Testcontainers (`startRabbitMq`, en `src/infrastructure/testing/rabbitmq.ts`) y lo para al
acabar. La primera vez se descarga la imagen.

## Docker

El servicio se empaqueta como una imagen Docker (`Dockerfile`) y se puede ejecutar junto a
MongoDB con `docker compose` (`docker-compose.yml`). Ambos están en la raíz del repositorio;
el comportamiento exigido es el requisito RNF-21 de la spec.

La imagen es **una sola para todos los entornos**: se construye sin ninguna variable y no
contiene secretos ni ficheros `.env`. La configuración (MongoDB, claves...) se inyecta como
variables de entorno al arrancar el contenedor.

### Construir y ejecutar la imagen

```bash
docker build -t projects-service .
docker run --rm -p 127.0.0.1:3000:3000 \
  -e MONGODB_URI=mongodb://host.docker.internal:27017 \
  -e MONGODB_DB=projects-service \
  projects-service
```

Las variables se pasan con `-e`, o todas juntas con `--env-file .env`. `host.docker.internal`
es la máquina anfitriona en Docker Desktop; en Linux añade
`--add-host=host.docker.internal:host-gateway`. Comprueba que responde con
`curl http://localhost:3000/api/v1/health/live`.

La imagen se construye en tres etapas (dependencias, compilación y ejecución). La última solo
lleva el resultado de `next build` en modo `standalone` y las dependencias que el servicio usa,
y se ejecuta con el usuario `node`, sin privilegios de root.

```mermaid
flowchart LR
  Repo["Repositorio<br/>(.dockerignore deja fuera .env,<br/>tests, docs y node_modules)"]
  subgraph deps["Etapa deps"]
    D1["package.json y<br/>package-lock.json"] --> D2["npm ci"]
  end
  subgraph build["Etapa build"]
    B1["node_modules<br/>y código fuente"] --> B2["next build<br/>(sin variables de entorno)"]
  end
  subgraph runner["Etapa runner: imagen final"]
    R1[".next/standalone y<br/>.next/static"] --> R2["usuario node<br/>node server.js"]
  end
  Repo --> D1
  Repo -- "código" --> B1
  D2 -- "node_modules" --> B1
  B2 -- "solo standalone y static" --> R1
```

Las dependencias de desarrollo (TypeScript...) existen solo en las dos primeras etapas: no llegan
a la imagen final. Al copiar primero `package*.json`, Docker reutiliza la capa de `npm ci` mientras
las dependencias no cambien.

### docker compose

El compose define tres servicios independientes: `app` (el servicio), `mongo` (MongoDB, con
sus datos en el volumen `mongo_data`) y `rabbitmq` (ver [RabbitMQ](#rabbitmq)). Necesita un fichero `.env` en la raíz, que no se sube
al repositorio:

```bash
cp .env.example .env    # y rellena los valores
```

Ojo: `.env` es para el compose y `.env.local` para `npm run dev`. Dentro del contenedor,
`localhost` es el propio contenedor, así que el compose sustituye `MONGODB_URI` por
`mongodb://mongo:27017/?replicaSet=rs0` aunque el `.env` apunte a `localhost`.

| Qué quieres                           | Comando                                                                           |
| ------------------------------------- | --------------------------------------------------------------------------------- |
| Todo                                   | `docker compose up -d`                                                            |
| MongoDB y RabbitMQ (para usar `npm run dev`) | `docker compose up -d mongo rabbitmq`: quedan en `localhost:27017` y `localhost:5672`, solo accesibles desde tu máquina |
| Solo el servicio, con otra MongoDB    | `APP_MONGODB_URI=mongodb://host:27017 docker compose up -d app`                   |

```mermaid
flowchart LR
  Dev(["Tu máquina"])
  Env[".env<br/>(fuera del repositorio)"]
  Ext[("MongoDB externa<br/>(opcional)")]
  subgraph compose["docker compose"]
    App["app<br/>imagen del Dockerfile"]
    Mongo[("mongo<br/>mongo:8, replica set rs0")]
    Vol[("volumen<br/>mongo_data")]
    Rabbit["rabbitmq<br/>rabbitmq:4.3-management"]
    RabbitVol[("volumen<br/>rabbitmq_data")]
  end
  Dev -- "127.0.0.1:3000" --> App
  Dev -. "127.0.0.1:27017<br/>(para npm run dev)" .-> Mongo
  Dev -. "127.0.0.1:5672 (AMQP)<br/>y 15672 (panel)" .-> Rabbit
  Env -- "env_file" --> App
  App -- "RABBITMQ_URL por defecto:<br/>el servicio rabbitmq" --> Rabbit
  App -- "MONGODB_URI por defecto:<br/>mongodb://mongo:27017/?replicaSet=rs0" --> Mongo
  App -. "APP_MONGODB_URI,<br/>si se define" .-> Ext
  Mongo --- Vol
  Rabbit --- RabbitVol
```

`app` no depende de `mongo`, a propósito: así el tercer caso no arranca la MongoDB del compose.
No hace falta esperar a MongoDB, porque el servicio se conecta la primera vez que la necesita
y `ready` responde 503 hasta que esté disponible.

Con `docker compose down` se paran y eliminan los contenedores y **los datos se conservan**; con
`docker compose down -v` se borra también el volumen y, con él, los datos. La MongoDB del
compose no tiene autenticación: es solo para desarrollo.

El servicio queda en `http://localhost:3000`, publicado solo en `127.0.0.1` (no es accesible desde otras
máquinas de la red, igual que MongoDB). Cambia el puerto con `APP_PORT` en el `.env`.

### Las claves de Identidad en docker compose

Dentro del contenedor, `localhost` no llega a tu máquina, así que el compose sustituye
`IDENTITY_JWKS_URL` por `http://host.docker.internal:8081/.well-known/jwks.json`; con
`APP_IDENTITY_JWKS_URL` se apunta a otra. `IDENTITY_JWT_ISSUER` se toma del `.env` tal cual:
es el valor que debe traer el token, no una dirección a la que se llame.

### Salud del contenedor

La imagen declara un `HEALTHCHECK` que consulta `/api/v1/health/live` cada 30 s (con 3 s de
límite y 10 s de margen al arrancar), y `docker ps` muestra el estado `healthy` o `unhealthy`.
Usa `live` y no `ready` a propósito: MongoDB va desplegada por separado y, si cae, reiniciar el
servicio no lo arregla. Si MongoDB no responde, el contenedor sigue `healthy` y es `ready` el que
da 503. Algunas plataformas de nube ignoran el `HEALTHCHECK` y piden sus propias sondas; la ruta
a usar es la misma.

### Parada

`docker stop` y `docker compose stop` envían `SIGTERM` y esperan un tiempo antes de matar el
proceso. El servicio se apaga solo, normalmente en menos de un segundo, pero puede tardar unos
segundos más si MongoDB es inalcanzable porque su nombre no se resuelve. Docker Desktop puede
traer un tiempo de espera de solo 1 s, que mataría al proceso (código de salida 137), por eso el
compose fija `stop_grace_period: 10s`. Si usas `docker run`, añade `--stop-timeout 10`.

### Integración continua

El job `docker` de `.github/workflows/ci.yml` construye la imagen, la arranca y comprueba que
llega a `healthy` y que `live` responde; después levanta el compose con un `.env` copiado de
`.env.example` y comprueba que `app` y `mongo` están `healthy` y que `ready` responde 200.

## Variables de entorno

Copia `.env.example` a `.env.local` (para `npm run dev`) o a `.env` (para `docker compose`) y
rellena los valores. Ningún secreto va en el código.

| Variable                  | Qué es                                                                       |
| ------------------------- | ---------------------------------------------------------------------------- |
| `IDENTITY_JWT_ISSUER`     | `iss` que deben traer los tokens; en local, `http://localhost:8080`           |
| `IDENTITY_JWKS_URL`       | URL de las claves públicas de Identidad (JWKS)                               |
| `MONGODB_URI`             | URL de conexión a MongoDB                                                    |
| `MONGODB_DB`              | Nombre de la base de datos                                                   |
| `MONGODB_TIMEOUT_MS`      | Espera máxima del driver; 2000 por defecto                                   |
| `LOG_LEVEL`               | Nivel de logs; `info` por defecto                                            |
| `GITHUB_APP_ID`           | Identificador de la GitHub App (lo usará G1)                                 |
| `GITHUB_APP_PRIVATE_KEY`  | Clave privada de la app en PEM, con los saltos como `\n` (la usará G1)       |
| `GITHUB_WEBHOOK_SECRET`   | Secreto con el que GitHub firma los avisos                                   |
| `SMEE_URL`                | Solo en desarrollo: canal de smee.io que usa `npm run webhooks`              |
| `APP_PORT`                | Solo del compose: puerto del host en el que se publica el servicio; 3000 por defecto |
| `APP_MONGODB_URI`         | Solo del compose: MongoDB que usa el servicio; por defecto, el servicio `mongo` del compose |
| `RABBITMQ_URL`            | URL de conexión a RabbitMQ; sin ella no se publican ni consumen eventos |
| `APP_RABBITMQ_URL`        | Solo del compose: RabbitMQ que usa el servicio; por defecto, el servicio `rabbitmq` del compose |
| `APP_IDENTITY_JWKS_URL`   | Solo del compose: JWKS que usa el servicio; por defecto, el puerto 8081 de tu máquina |
