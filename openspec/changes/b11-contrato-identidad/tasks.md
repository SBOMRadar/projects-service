# Tasks

Un commit por tarea, con sus tests y su documentación. Antes de marcar cada una: `npm run lint`,
`npm run typecheck`, `npm run format:check` y `npm test`.

## 1. Claves de Identidad

- [ ] 1.1 Crear el módulo de claves: pide el JWKS y lo cachea (refresco a los 10 min o ante un
      `kid` desconocido, 30 s entre peticiones, llamada compartida, 5 s de espera, claves
      anteriores si falla y 503 sin la clave). Tests con JWKS simulado de cada escenario de
      RNF-09. Documentar la caché en `docs/desarrollo/base.md`.

## 2. Contrato del token

- [ ] 2.1 Adaptar `jwt.ts` al contrato usando el módulo de claves: `RS256`, `kid`, `iss`,
      `aud`, `org`, `org_role`, y `AuthUser` con `role`. Sustituir las variables de la PEM por
      `IDENTITY_JWT_ISSUER` e `IDENTITY_JWKS_URL`. Actualizar los tests de `jwt`, auditoría y
      aislamiento con los escenarios de RNF-01. Actualizar `.env.example` (y la URL para
      compose), la descripción de la autenticación, sus diagramas y las variables en
      `base.md`, y el estado del código en `docs/contratos/identidad.md`.

## 3. Permisos

- [ ] 3.1 Añadir `ForbiddenError` (403), la tabla de permisos y la declaración por método en
      `routeHandlers`, comprobada en `withApi`. Tests de permitido, denegado y sin permiso
      declarado. Documentarlo en `base.md`, con sus diagramas de errores y de la petición.
- [ ] 3.2 Exigir `audit:read` en `GET /api/v1/audit-log` y documentar el 403 y el 503 en
      OpenAPI. Tests con los cinco roles. Actualizar el apartado de auditoría de `base.md` y
      `identidad.md`.

## 4. Simulador de Identidad

- [ ] 4.1 Crear el script y `npm run identity`: claves en memoria, JWKS en el puerto 8081 y un
      token por rol. Test de que la API acepta sus tokens. Explicar en `base.md` cómo probar
      en local.
