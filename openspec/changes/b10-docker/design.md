# Design

## Context

Estado actual del servicio, relevante para empaquetarlo (motivación y alcance en `proposal.md`, requisito en `specs/base/spec.md`):

- La conexión a MongoDB es perezosa (`src/infrastructure/mongo.ts`): se abre en la primera consulta y un fallo no se guarda en caché. Por eso el proceso arranca aunque MongoDB no esté.
- Toda la configuración se lee de `process.env` en el momento de usarla (`requireEnv`): nada se fija al construir. `MONGODB_URI` y `MONGODB_DB` son obligatorias; `MONGODB_TIMEOUT_MS`, `LOG_LEVEL` e `IDENTITY_JWT_ALGORITHM` tienen valor por defecto.
- `/api/v1/health/live` no toca ninguna dependencia; `/api/v1/health/ready` comprueba MongoDB (RNF-15, ya implementado).
- Los logs salen en JSON por la salida estándar (`pino`), como pide L07 (factor XI).
- No hay carpeta `public/` ni dependencias nativas. `package-lock.json` está en el repositorio. CI usa Node 22 y `engines` pide `>=20`.
- `.gitignore` ya excluye `.env` y `.env*.local`; `.env.example` sí se sube.

## Goals / Non-Goals

**Goals:**

- Una única imagen, construida una vez y válida para cualquier entorno (L07, factor V y patrón "Externalized configuration").
- Imagen pequeña y de arranque rápido, con todo el proceso automatizado dentro del Dockerfile.
- Que un desarrollador pueda levantar servicio y MongoDB con un solo comando, y también cada uno por separado.

**Non-Goals:**

- Versionado e identificador de release de la imagen (etiquetas, `LABEL`): llegarán con la publicación en un registro, que queda fuera.
- Cerrar la conexión de MongoDB de forma ordenada al apagar el servicio: es una mejora del código, no del empaquetado.
- Imagen distinta para desarrollo (con recarga en caliente): para eso se sigue usando `npm run dev`.

## Decisions

### D1. Tres etapas: dependencias, build y ejecución

El `Dockerfile` tiene tres etapas: `deps` (`npm ci` con `package*.json`), `build` (copia el código y ejecuta `next build`) y `runner` (solo lo necesario para ejecutar). Se copia `package*.json` y se instala antes de copiar el código, para que Docker reutilice la caché de la capa de dependencias mientras no cambien (L07: "pon lo más costoso lo más arriba posible").

**Alternativas:** una sola etapa (imagen grande, con dependencias de desarrollo y herramientas de build dentro); dos etapas sin separar `deps` (funciona igual, pero cada cambio de código reinstala las dependencias).

### D2. `output: "standalone"` en `next.config.ts`

`next build` genera `.next/standalone` con un `server.js` y solo las dependencias que el servicio usa. La etapa `runner` copia esa carpeta y `.next/static`; no hay `public/` que copiar. Se arranca con `node server.js`. Todo el copiado vive en el Dockerfile, así que no hay pasos manuales.

**Alternativa:** multi-stage sin `standalone`, copiando todo `node_modules` (imagen bastante mayor y más lenta de descargar y desplegar). El usuario eligió `standalone` siempre que fuese automático y redujera el peso.

### D3. Imagen base `node:22-alpine`

Misma versión de Node que usa CI, así que lo que se prueba es lo que se despliega. Alpine pesa mucho menos que la variante `slim` y el servicio no tiene dependencias nativas que dependan de glibc.

**Alternativas:** `node:22-slim` (basada en Debian, más compatible con módulos nativos, pero más pesada). Si apareciese una dependencia nativa incompatible con Alpine, se cambia a `slim` sin tocar nada más.

### D4. El build no necesita ninguna variable de entorno

`next build` se ejecuta sin `MONGODB_URI`, claves ni secretos. La configuración se inyecta solo al arrancar el contenedor, de modo que el contenido de la imagen no depende del entorno y nunca puede contener un secreto. Para esto se confía en que ningún módulo lea variables al importarse; la primera tarea lo comprueba con un build real.

### D5. Ejecución sin privilegios y con variables mínimas

La etapa `runner` corre como el usuario `node` (no root), con `NODE_ENV=production`, `NEXT_TELEMETRY_DISABLED=1`, `PORT=3000` y `HOSTNAME=0.0.0.0` (sin esto Next escucha solo en la interfaz del propio contenedor y no recibe tráfico desde fuera). El arranque usa la forma `exec` (`CMD ["node", "server.js"]`) para que `node` sea el proceso principal y reciba la señal de parada de Docker (L07, factor IX).

### D6. Healthcheck en el `Dockerfile`, con `live` y sin `curl`

`HEALTHCHECK` consulta `/api/v1/health/live` ejecutando `node -e "fetch(...)"`, con el puerto leído de `PORT`. Así no hace falta instalar `curl` ni depender de la herramienta que traiga la imagen base. Valores iniciales: `--interval=30s --timeout=3s --start-period=10s --retries=3`.

Se declara en el `Dockerfile` y no en el compose para que viaje con la imagen. Se usa `live` y no `ready` porque MongoDB va desplegado por separado: si se cae, un reinicio del servicio no lo arregla y solo añadiría cortes (RNF-15 ya distingue ambos endpoints). Algunas plataformas (Azure, AWS) ignoran `HEALTHCHECK` y piden sus propias sondas; la ruta es la misma, así que no hay trabajo perdido.

### D7. `docker-compose.yml` con dos servicios sin dependencia entre sí

- **`mongo`**: imagen oficial de MongoDB, volumen con nombre para `/data/db` y healthcheck propio. Se publica solo en `127.0.0.1:27017`, para poder usarlo con `npm run dev` y herramientas de escritorio sin exponerlo a la red. Sin autenticación: es solo para desarrollo local.
- **`app`**: `build: .`, `env_file: .env` (obligatorio: si falta, Compose falla) y puerto `127.0.0.1:${APP_PORT:-3000}:3000`, también solo accesible desde la máquina local, para no exponer la API en la red.

`app` **no** declara `depends_on: mongo`. Si lo hiciera, `docker compose up app` arrancaría también el MongoDB del compose, y el escenario "servicio y MongoDB por separado" no se cumpliría. No hace falta: la conexión es perezosa y `ready` responde 503 hasta que MongoDB esté listo (comportamiento ya especificado).

**Alternativas:** `depends_on` con `condition: service_healthy` (orden de arranque garantizado, pero acopla ambos servicios); perfiles de Compose (más flexible, pero más complejo de explicar para un caso que ya se cubre sin ellos).

### D8. `MONGODB_URI` dentro de Compose

En `.env`, `MONGODB_URI` apunta a `localhost`, que es lo correcto para `npm run dev`; dentro del contenedor `localhost` es el propio contenedor. El compose define para `app`: `MONGODB_URI: ${APP_MONGODB_URI:-mongodb://mongo:27017}`. Por defecto usa el servicio `mongo` del compose; con `APP_MONGODB_URI` en el entorno se apunta a una MongoDB externa. `environment` tiene prioridad sobre `env_file`, y usar un nombre de variable distinto evita que el valor `localhost` de `.env` se cuele en la interpolación.

**Alternativa:** documentar que hay que editar `MONGODB_URI` en `.env` al cambiar entre `npm run dev` y compose (más simple, pero fácil de olvidar y fuente de errores).

### D9. `.dockerignore`

Excluye `node_modules`, `.next`, `.git`, `.env*` (salvo `.env.example`), `hourlog`, `docs`, `openspec`, `coverage` y los ficheros de tests, para que el contexto de build sea pequeño y para que ningún `.env` local pueda entrar en la imagen (escenario "La imagen no contiene secretos").

### D10. Verificación

- Manual, en la propia tarea: construir la imagen, arrancarla y comprobar cada escenario de la spec con `docker` (incluida la parada con `docker stop`, para confirmar que el servicio recibe la señal y se apaga rápido).
- Automática: un job nuevo en `.github/workflows/ci.yml` que construye la imagen, la arranca y comprueba que `/api/v1/health/live` responde 200. Evita que el `Dockerfile` se rompa sin que nadie lo note, como ocurriría si solo se probase a mano. Confirmado por el equipo, aunque modifica el CI.

### D11. Documentación

Sección nueva "Docker" en `docs/desarrollo/base.md` (construir, arrancar, variables, comandos de compose y cómo usar una MongoDB externa), más una línea en `README.md` y un diagrama Mermaid (confirmado por el equipo) con las etapas de la imagen y la topología del compose, junto a la sección que ilustra. La variable `APP_PORT` y `APP_MONGODB_URI` se documentan en `.env.example`.

## Risks / Trade-offs

- [El build lee alguna variable al importar un módulo y falla sin ella] → La tarea 1 hace un build real sin variables; si falla, se corrige el módulo para leerla en runtime, nunca se inyecta un valor falso en la imagen.
- [Alpine incompatible con alguna dependencia futura] → Cambiar a `node:22-slim` es una línea (D3).
- [`HOSTNAME` mal configurado deja el servicio inaccesible desde fuera del contenedor] → Se fija en la imagen (D5) y lo cubre el escenario del compose.
- [MongoDB sin autenticación en el compose] → Solo publicado en `127.0.0.1` y documentado como entorno de desarrollo; fuera de alcance endurecerlo.
- [`next build` dentro de Docker más lento que en local] → La caché de capas de D1 lo amortigua; no se optimiza más en este change.
- [El PEM de `IDENTITY_JWT_PUBLIC_KEY` pierde los saltos de línea en `env_file`] → Documentar el formato con `\n` ya usado por el servicio y entrecomillar el valor.

## Migration Plan

No hay datos ni API que migrar. El `Dockerfile` y el compose son ficheros nuevos y `output: "standalone"` no afecta a `npm run dev` ni a `npm start`. Si algo falla, se revierte el commit; no hay efectos en otros servicios.
