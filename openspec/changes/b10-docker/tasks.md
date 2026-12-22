# Tasks

## 1. Imagen Docker

- [x] 1.1 Añadir `output: "standalone"` a `next.config.ts`. Se verifica ejecutando `npm run build` sin ninguna variable de entorno definida (D4 del diseño): termina sin errores y genera `.next/standalone/server.js`; si el build falla por leer una variable al importar un módulo, se corrige ese módulo para leerla en runtime. Además, `npm run lint`, `npm run typecheck` y `npm test` siguen en verde.
- [x] 1.2 Crear `.dockerignore` (D9) y el `Dockerfile` de tres etapas (`deps`, `build`, `runner`) sobre `node:22-alpine`, con la copia de `.next/standalone` y `.next/static`, usuario `node`, `NODE_ENV`, `NEXT_TELEMETRY_DISABLED`, `PORT` y `HOSTNAME` y arranque con `CMD ["node", "server.js"]`. Se verifica con `docker build` sin errores, y con `docker run` pasando `MONGODB_URI` y `MONGODB_DB`: `GET /api/v1/health/live` responde 200 desde el host, el proceso corre como `node` y no como root, la imagen no contiene ningún `.env` ni `node_modules` de desarrollo (`docker run --rm <imagen> ls -a` y `du`), y se anota el tamaño de la imagen.
- [x] 1.3 Añadir el `HEALTHCHECK` al `Dockerfile` (D6): `node -e "fetch(...)"` contra `/api/v1/health/live`, con el puerto de `PORT` y los tiempos del diseño. Se verifica con `docker ps` / `docker inspect` mostrando el contenedor como `healthy`; arrancando el contenedor sin MongoDB accesible, sigue `healthy`, `live` responde 200 y `ready` responde 503; y con `docker stop` el contenedor termina en pocos segundos (el proceso recibe la señal de parada), no por el tiempo máximo de 10 s.

## 2. docker compose

- [x] 2.1 Crear `docker-compose.yml` (D7 y D8) con los servicios `mongo` (imagen oficial, volumen con nombre, healthcheck propio, puerto solo en `127.0.0.1`) y `app` (`build: .`, `env_file: .env` obligatorio, `MONGODB_URI` con `${APP_MONGODB_URI:-mongodb://mongo:27017}`, puerto `${APP_PORT:-3000}:3000` y sin `depends_on`), y documentar `APP_PORT` y `APP_MONGODB_URI` en `.env.example`. Se verifica con `docker compose config` sin errores y, a mano, con los escenarios de la spec: `docker compose up` deja `ready` en 200; `docker compose up mongo` arranca solo Mongo; `docker compose up app` con `APP_MONGODB_URI` apuntando a una Mongo externa funciona sin levantar `mongo`; sin `.env` Compose falla con un mensaje claro; y tras `docker compose rm` del contenedor de Mongo y volver a levantarlo, los datos escritos antes siguen ahí.

## 3. CI

- [x] 3.1 Añadir a `.github/workflows/ci.yml` un job que construya la imagen, la arranque con variables de entorno de prueba y compruebe con reintentos que `/api/v1/health/live` responde 200, mostrando los logs del contenedor si falla. Se verifica con `npm run format:check` sobre el YAML, ejecutando en local los mismos comandos del job (build, `docker run`, `curl` con reintentos) y comprobando que el job nuevo sale en verde en el PR, sin romper el job `ci` existente.

## 4. Documentación

- [ ] 4.1 Añadir la sección «Docker» a `docs/desarrollo/base.md`: construir la imagen, arrancarla con `docker run`, usar `docker compose` (todo, solo Mongo, solo el servicio con una Mongo externa), el `.env` y el formato del PEM con `\n`, el healthcheck y por qué usa `live`; actualizar la tabla de variables con `APP_PORT` y `APP_MONGODB_URI` y añadir una línea en `README.md`. Se verifica ejecutando cada comando tal como está escrito en la documentación y con `npm run format:check` sin errores.
- [ ] 4.2 Añadir en esa sección un diagrama Mermaid de las etapas de la imagen y de la topología del compose (el tipo de diagrama se acuerda con el equipo antes de escribirlo). Se verifica comprobando que el bloque `mermaid` se renderiza en la vista previa de GitHub o de VS Code y que refleja el `Dockerfile` y el compose tal como quedaron.

## 5. Cierre

- [ ] 5.1 Ejecutar `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test` y `npm run build`, y repasar contra `specs/base/spec.md` los ocho escenarios de RNF-21 con la imagen y el compose finales. Se verifica con los cinco comandos sin errores y cada escenario comprobado.

## Workflow follow-up

- Revisión humana de la implementación antes de cada commit (un commit por tarea).
- Anotar el RNF-21 en el análisis funcional (PDF), que no se edita desde el repositorio.
- Comprobar que el job `docker` de CI sale en verde en el PR y, si el equipo quiere que bloquee el merge, añadirlo a los checks obligatorios de `main` en GitHub.
