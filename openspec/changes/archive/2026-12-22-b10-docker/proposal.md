# Proposal

Issue de origen: [#42 · B10 · Despliegue con Docker](https://github.com/SBOMRadar/projects-service/issues/42)

## Why

El servicio solo se puede arrancar hoy con `npm run dev` o `npm start` sobre una máquina con Node y MongoDB instalados a mano. Para entregarlo y desplegarlo hace falta empaquetarlo como una imagen Docker reproducible, de la que se pueda partir más adelante para desplegar de forma automática a partir de las releases del proyecto (L07, 12-factor: una imagen para todos los entornos, con la configuración inyectada al arrancar).

## What Changes

- Un `Dockerfile` multi-stage: una etapa construye con `next build` y otra, mínima, ejecuta solo lo necesario. Usa el modo `standalone` de Next.js (`output: "standalone"` en `next.config.ts`) para que la imagen pese poco y arranque rápido, con todo el copiado de ficheros automatizado dentro del Dockerfile.
- Un `.dockerignore` para que `node_modules`, `.env*`, `.git` y los artefactos de build no entren en el contexto de construcción.
- Un `docker-compose.yml` para ejecutar en local el servicio y MongoDB como dos servicios independientes: el servicio solo conoce `MONGODB_URI`, así que se puede levantar solo Mongo o solo el servicio apuntando a una Mongo externa. El servicio se construye desde el repositorio (`build: .`) y los datos de Mongo viven en un volumen.
- Configuración solo por variables de entorno, leídas de un `.env` fuera del repositorio (con `.env.example` como plantilla). La imagen no contiene ningún secreto.
- Healthcheck del contenedor contra `/api/v1/health/live`, que no depende de MongoDB.
- Documentación de cómo construir y ejecutar el servicio en `docs/desarrollo/base.md`, con un diagrama Mermaid de las etapas de la imagen y de la topología del compose.
- Un job en CI (`.github/workflows/ci.yml`) que construye la imagen, la arranca y comprueba que `/api/v1/health/live` responde 200, para que el `Dockerfile` no se rompa sin que nadie lo note.
- Nuevo requisito **RNF-21** en la capacidad `base`. Se numera de forma consecutiva a RNF-20 del análisis funcional, que todavía no lo recoge (v1.0).

### Requisitos que cubre

- **RNF-21 (nuevo)**: empaquetado y ejecución del servicio como contenedor.
- **RNF-06**: ningún secreto en el código ni en la imagen. B10 lo extiende al empaquetado.
- **RNF-15**: B10 usa el endpoint `live` de salud ya existente para el healthcheck, sin modificarlo.

### Fuera de alcance

- Publicar la imagen en un registro (GHCR, ACR, ECR) y el workflow de GitHub Actions que construya y despliegue a partir de las releases.
- Elegir proveedor de nube (Azure o AWS): la imagen es agnóstica.
- Endurecer MongoDB para producción (autenticación, réplicas, copias de seguridad): el servicio de base de datos del compose es solo para desarrollo local.
- Orquestadores (Kubernetes) y gestores de secretos externos.

### Acuerdos pendientes con otros microservicios

Ninguno: B10 no cambia contratos ni eventos. Queda abierto con el equipo, fuera de este change, el proveedor de nube y el registro de imágenes (riesgo R-08 del análisis funcional).

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `base`: nuevo requisito RNF-21, empaquetado y ejecución del servicio como contenedor Docker (imagen sin secretos, configuración por variables de entorno, healthcheck, y servicio y MongoDB ejecutables por separado con docker compose).

## Impact

- **Archivos nuevos**: `Dockerfile`, `.dockerignore`, `docker-compose.yml`.
- **Archivos modificados**: `next.config.ts` (`output: "standalone"`), `.env.example` si hace falta alguna variable más, `docs/desarrollo/base.md`, `README.md` y `.github/workflows/ci.yml` (job nuevo).
- **API y comportamiento**: sin cambios; ningún endpoint nuevo.
- **Dependencias**: ninguna en `package.json`. Se necesita Docker para construir y ejecutar la imagen.
- **Spec viva**: se añadirá RNF-21 a `openspec/specs/base/` al archivar el change.
