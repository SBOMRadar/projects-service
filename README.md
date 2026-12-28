# projects-service

Microservicio de Proyectos e ingesta de SBOM Radar: gestiona proyectos, repositorios de GitHub/GitLab y fuentes manuales, y genera el SBOM de cada versión.

## Desarrollo

Requisitos: Node.js 20 o superior.

```bash
npm install
cp .env.example .env.local   # rellena los valores
npm run dev                  # http://localhost:3000/api/v1/health/live
```

| Script                 | Descripción                     |
| ---------------------- | ------------------------------- |
| `npm run lint`         | ESLint                          |
| `npm run format:check` | Comprueba el formato (Prettier) |
| `npm run typecheck`    | Comprueba tipos con `tsc`       |
| `npm test`             | Tests con Vitest                |
| `npm run build`        | Build de producción             |

CI (GitHub Actions) ejecuta lint, formato, tipos, tests y build en cada push y PR.

Para ejecutar el servicio y MongoDB en contenedores: `cp .env.example .env` y `docker compose up -d`
(guía completa en [`docs/desarrollo/base.md`](docs/desarrollo/base.md#docker)).

## Estructura

- `src/app/api/v1/` — route handlers de la API.
- `src/domain/`, `src/services/`, `src/infrastructure/` — lógica de dominio, casos de uso y acceso a MongoDB/servicios externos.
- `src/lib/` — utilidades transversales (autenticación, errores, métricas, OpenAPI…).
- `docs/desarrollo/base.md` — guía para crear rutas y trabajar con la base de la API.
- `openspec/` — specs y changes (contexto del proyecto en `openspec/config.yaml`).
