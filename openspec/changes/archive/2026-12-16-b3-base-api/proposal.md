# Proposal

Issue de origen: [#3 · B3 Base de la API (JWT, aislamiento, errores, OpenAPI)](https://github.com/SBOMRadar/projects-service/issues/3). Rama y change: `b3-base-api`.

## Why

Todos los endpoints del microservicio (proyectos, fuentes, versiones, repositorios…) necesitan las mismas reglas transversales: autenticación con el JWT de Identidad, aislamiento por organización, errores con formato común, trazabilidad y documentación. Si cada issue las resolviera por su cuenta, tendríamos implementaciones distintas y comportamientos incoherentes entre endpoints. B3 las construye una sola vez, antes de P1 y del resto de issues funcionales, que las reutilizarán.

## What Changes

- Validación local del JWT de Identidad en todas las peticiones a `/api/v1`, salvo webhooks, salud y métricas. Las métricas las consulta Prometheus, que no envía JWT: el endpoint queda abierto en la aplicación y se protege no exponiéndolo desde el API Gateway. Se asume un contrato provisional del token (`sub`: id del usuario, `org_id`: id de su organización, `roles`: roles del usuario en ella), pendiente de acordar con Identidad. El plan y los límites no van en el token: se consultan a Identidad (RF-34, L1).
- Contexto de la petición con el usuario y la organización extraídos del token, y una forma común de acotar el acceso a los datos a la organización del usuario: un recurso de otra organización devuelve 404, no 403.
- Errores en formato RFC 9457 (`application/problem+json`) para todos los casos de fallo, incluidos los no controlados.
- Identificador de correlación: se acepta el de la petición entrante, o se genera si falta, y se devuelve en la respuesta y en los errores.
- API versionada bajo `/api/v1`, documentada con OpenAPI (documento servido por la propia API).
- Endpoints de salud (ya existe un esqueleto en `/api/v1/health`) y de métricas para Prometheus.

## Capabilities

### New Capabilities

- `base`: reglas transversales de la API: autenticación por JWT, aislamiento por organización, formato de errores, identificador de correlación, versionado y documentación OpenAPI, salud y métricas. Es una capacidad nueva (ya añadida a la lista de `openspec/config.yaml`).

### Modified Capabilities

Ninguna: `openspec/specs/` está vacía.

## Requisitos que cubre

No cubre ningún RF; es infraestructura transversal sobre la que se construyen los RF de las demás issues.

- RNF-01 · Peticiones autenticadas con el JWT de Identidad, salvo webhooks y salud.
- RNF-02 · Aislamiento entre organizaciones (404 ante recursos de otra).
- RNF-14 · Identificador de correlación en las peticiones (en eventos lo hace B4, #4).
- RNF-15 · Endpoints de salud y métricas para Prometheus.
- RNF-17 · API REST versionada (`/api/v1`) y documentada con OpenAPI.
- RNF-19 · Errores en formato común (RFC 9457).

## Fuera de alcance

- Circuit breaker, timeouts y reintentos en llamadas salientes (RNF-08): lo hace B6 (#38), que depende de B3 para traducir los fallos al formato de error.
- Outbox, eventos y correlación en eventos (RNF-09, parte de RNF-14): B4 (#4).
- Firma de webhooks (RNF-03): G4 (#20) y G7 (#23). B3 solo deja los webhooks exentos de JWT.
- Auditoría (RNF-16): el componente común de registro es B7 (#39) y su consulta B8 (#40); cada issue que ejecuta una acción auditable (V4, V7, G2, G6, P3) lo usa.
- Consultas a la base de datos de recursos reales: aún no existen. B3 deja el mecanismo de aislamiento y lo prueba con un recurso de ejemplo; lo aplican P1 y las siguientes.
- Login, usuarios y emisión de tokens: son de Identidad.

## Acuerdos pendientes con otros microservicios

- **Identidad:** contenido del JWT y nombres de los roles. Se parte de un contrato provisional (`sub`, `org_id`, `roles`) y se revisará cuando se cierre.
- **Identidad:** nombres de los roles y cuáles pueden consultar la auditoría (B8).
- **Identidad:** cómo se obtiene la clave de validación del token (por ejemplo JWKS o secreto compartido).
- **API Gateway:** que deje pasar sin JWT las rutas de salud y los webhooks, y que no publique `/metrics` al exterior (solo Prometheus, desde la red interna).

## Impact

- Código nuevo en `src/` (autenticación, contexto de la petición, errores, correlación, OpenAPI, métricas) y ampliación de `src/app/api/v1/health`.
- Nuevas variables de entorno para la validación del JWT (sin secretos en el código). Se detallarán en el diseño.
- Posibles dependencias nuevas (librería JWT, generación o servido de OpenAPI, métricas, logs). Se deciden en el diseño con las alternativas.
- Todas las issues posteriores dependen de esta base; B6 (#38) depende explícitamente de ella.
