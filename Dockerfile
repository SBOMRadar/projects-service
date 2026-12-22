# Imagen de projects-service en tres etapas. La configuración (MongoDB, claves...)
# NO se incluye aquí: se inyecta como variables de entorno al arrancar el contenedor.

# ---- deps: instala las dependencias ----
# Se copia solo package*.json para que Docker reutilice esta capa mientras no cambien.
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---- build: compila la aplicación ----
# Necesita las dependencias de desarrollo (TypeScript). No requiere ninguna variable de entorno.
FROM node:22-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ---- runner: lo mínimo para ejecutar ----
# `output: "standalone"` deja en .next/standalone un server.js con solo las dependencias que usa.
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static

# Sin privilegios de root
USER node
EXPOSE 3000

# Forma exec: node es el proceso principal y recibe directamente la señal de parada.
CMD ["node", "server.js"]
