# Design

## Context

`src/lib/jwt.ts` es el único punto que conoce el token: carga una clave PEM del entorno y
`authenticate` devuelve `{ userId, orgId, roles }`. No hay ningún control por rol. La única
ruta protegida es `GET /api/v1/audit-log`. Motivación en proposal.md.

## Goals / Non-Goals

**Goals:**

- Cumplir el [contrato con Identidad](../../../docs/contratos/identidad.md) sin que cambie la
  forma de crear rutas, salvo al declarar un permiso.
- Seguir funcionando si Identidad cae.

**Non-Goals:**

- Reintentos y circuit breaker: llegan con el cliente HTTP de B6 (#38).
- Permisos que todavía no tienen ruta.

## Decisions

### Caché de claves propia

Un módulo nuestro pide el JWKS y guarda las claves; `jose` solo importa el conjunto y verifica
la firma.

- Se refresca al validar un token si las claves tienen más de **10 minutos** o si el `kid` no
  está en ellas.
- Entre dos peticiones pasan al menos **30 s**, hayan ido bien o mal. Las peticiones
  simultáneas comparten la misma llamada.
- Cada llamada espera como mucho **5 s**.
- Si el refresco falla, se conservan las claves anteriores sin límite de tiempo. Si no está la
  del `kid`, se responde 503.
- Las claves viven en memoria: al reiniciar se vuelven a pedir.

Alternativas: la caché de `jose` (`createRemoteJWKSet`) falla cuando caduca y Identidad no
responde; combinarla con una copia de reserva obliga a entender dos cachés.

La llamada queda aislada en una función para que B6 pueda sustituirla por su cliente.

### Contrato del token

- `jwt.ts` sigue siendo el único que conoce los claims. `AuthUser` pasa a
  `{ userId, orgId, role }`, con `role` limitado a los cinco roles.
- Solo se admite `RS256`, fijo en el código. Sin `kid` es 401.
- `IDENTITY_JWT_ISSUER` e `IDENTITY_JWKS_URL` son obligatorias; si faltan, es un 500, como
  hoy. El `aud` (`sbom-radar`) es un valor acordado y queda fijo en el código.

### Permisos centrales

Una tabla relaciona cada permiso con sus roles (hoy, `audit:read`). La ruta declara el
permiso **por método** en `routeHandlers`, y `withApi` lo comprueba después de autenticar y
antes del handler. Sin permiso, `ForbiddenError` (403 en `problem+json`).

Por método y no por ruta, porque en el cuadro de roles leer y escribir un mismo recurso
piden permisos distintos. Alternativas descartadas: listar los roles en cada ruta (se
repiten y divergen) y comprobarlo dentro del handler (fácil de olvidar).

### Simulador de Identidad

`npm run identity` arranca un script que genera un par de claves en memoria, sirve el JWKS en
`http://localhost:8081/.well-known/jwks.json` e imprime un token por rol, con
`iss` `http://localhost:8080`. Los tokens dejan de valer al reiniciarlo, y así no hay ninguna
clave privada en disco. Los tests simulan el JWKS por su cuenta, sin el script.

## Risks / Trade-offs

- [Una clave retirada sigue valiendo mientras Identidad esté caída] → Aceptado: exige que
  coincidan una clave comprometida y una caída. Reiniciar el servicio la descarta.
- [Una clave recién rotada puede dar 401 hasta 30 s] → Aceptado: rotan cada 90 días.
- [Sin reintentos hasta B6, un fallo puntual al arrancar da 503] → La siguiente petición
  pasados 30 s vuelve a intentarlo.
- [Con Identidad caída, las peticiones que coinciden con un refresco esperan hasta 5 s] →
  Como mucho una vez cada 30 s.
- [Los acuerdos comunes aún pueden cambiar] → Los claims están solo en `jwt.ts` y los roles
  en la tabla de permisos.

## Migration Plan

No hay despliegue ni datos que migrar. Al integrar el cambio, cada persona sustituye en su
`.env` y `.env.local` las dos variables de la PEM por las dos nuevas. Con `docker compose`,
la URL del JWKS apunta a `host.docker.internal` en lugar de `localhost`. Para volver atrás
basta con revertir el PR.
