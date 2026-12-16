# Tasks

## 1. Preparación

- [x] 1.1 Instalar `jose`, `zod`, `@asteasolutions/zod-to-openapi`, `prom-client` y `mongodb`, y `mongodb-memory-server` como dependencia de desarrollo; documentar `IDENTITY_JWT_PUBLIC_KEY`, `IDENTITY_JWT_ALGORITHM` y `MONGODB_URI` en `.env.example`. Se verifica con `npm install` y `npm run typecheck` sin errores.

## 2. Errores y correlación

- [x] 2.1 Crear los errores de aplicación y su conversión a `application/problem+json` (RNF-19), sin filtrar detalles internos en los 500. Se verifica con tests unitarios de 400 (con campos inválidos), 401, 404 y 500.
- [x] 2.2 Crear el módulo de identificador de correlación: lectura de `X-Correlation-Id`, validación (hasta 128 caracteres alfanuméricos, `-` y `_`) y generación de un UUID (RNF-14). Se verifica con tests unitarios de id válido, ausente y no válido.

## 3. `withApi` y rutas

- [x] 3.1 Instalar `pino` y crear el módulo de logs (`LOG_LEVEL` en `.env.example`); crear `withApi` con correlación, logger por petición y conversión de errores, aún sin autenticación; envolver con él el `health` actual; añadir el test guardián que falla si algún `route.ts` no usa `withApi`; y crear `docs/desarrollo/base.md` con la sección de rutas y errores, y su fila en `docs/README.md`. Se verifica con tests de que el id sale en la respuesta y en los errores, y de que el guardián falla ante una ruta sin envolver.
- [x] 3.2 Responder con el formato de error a las rutas desconocidas bajo `/api/v1` (404, con una ruta comodín) y a los métodos no permitidos (405, con un ayudante `routeHandlers` que también exporta `OPTIONS`); usarlo en `health` y documentarlo en `docs/desarrollo/base.md`. Se verifica con un test de cada caso.

## 4. Autenticación

- [x] 4.1 Crear el módulo de validación del JWT con `jose`: firma, algoritmo configurado, expiración obligatoria y lectura de `sub`, `org_id` y `roles` en un único punto (RNF-01). Se verifica con tests, usando un par de claves generado en el test, de token válido, caducado, sin `exp`, con firma inválida, con `alg: none`, con confusión de algoritmo (HS256 firmado con la clave pública) y sin `sub` o sin `org_id`, y de configuración incorrecta (error que no es 401).
- [x] 4.2 Integrar la autenticación en `withApi`, con `{ public: true }` para las rutas exentas y `WWW-Authenticate: Bearer` en los 401; documentar en `docs/desarrollo/base.md` la autenticación y las variables de entorno. Se verifica con tests de 401 sin token, con token inválido y de rutas públicas accesibles sin token.

## 5. Métricas

- [x] 5.1 Registrar en `withApi` un contador de peticiones (ruta como patrón, método y estado) y un histograma de duración con `prom-client`, y exponer `/api/v1/metrics` en formato Prometheus (RNF-15). Excluir de la medición `/metrics` y la salud, y etiquetar las rutas desconocidas como `unmatched`. Se verifica con tests de que, tras varias peticiones, la salida incluye las series esperadas con la ruta como patrón, de que las rutas desconocidas forman una sola serie y de que `/metrics` y la salud no se cuentan.

## 6. MongoDB y salud

- [x] 6.1 Crear la conexión única a MongoDB desde `MONGODB_URI` e implementar `/api/v1/health/live` y `/api/v1/health/ready` (503 si MongoDB no responde), sustituyendo al `health` actual (RNF-15), con una lista ampliable de comprobaciones de dependencias y el tiempo de espera en `MONGODB_TIMEOUT_MS`. Se verifica con tests con `mongodb-memory-server`: `live` en 200 siempre, `ready` en 200 con la base de datos disponible y en 503 con ella parada.

## 7. Aislamiento por organización

- [x] 7.1 Crear la clase `ScopedRepository` que añade el `orgId` del token a todo filtro e inserción (RNF-02, con `_id` UUID y listados paginados), y un recurso de ejemplo con rutas de ejemplo solo para los tests; documentar en `docs/desarrollo/base.md` el patrón del repositorio acotado. Se verifica con tests de recurso propio (200), de otra organización (404), de listados acotados y de una organización indicada en la petición que se ignora.

## 8. OpenAPI

- [ ] 8.1 Registrar los esquemas con `zod-to-openapi`, generar el documento con la seguridad JWT y el esquema de error, y servirlo sin autenticación en `/api/v1/openapi.json` (RNF-17); documentar en `docs/desarrollo/base.md` cómo registrar un endpoint. Se verifica con un test que valida la estructura del documento y comprueba que declara la seguridad JWT y el formato de error.

## 9. Cierre

- [ ] 9.1 Ejecutar `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test` y `npm run build`, y repasar que `docs/desarrollo/base.md` y `docs/README.md` reflejan lo construido. Se verifica con los cinco comandos sin errores.1

## Workflow follow-up

- Archivar el change con `/opsx:archive` y abrir el PR con «Closes #3» desde la rama `b3-base-api`.
