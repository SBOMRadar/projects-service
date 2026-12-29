# Proposal

## Why

El servicio depende de GitHub, GitLab e Identidad, y un fallo o una lentitud de cualquiera de
ellos no debe arrastrar al nuestro (RNF-08). Hoy solo hay una llamada saliente, la del JWKS, con
un timeout propio y sin reintentos ni circuit breaker. G1, G7 y L1 necesitan un cliente común
antes de empezar, para que ninguno implemente el suyo.

Issue de origen: [#38 · B6 Cliente HTTP resiliente](https://github.com/SBOMRadar/projects-service/issues/38).

## What Changes

- Nuevo cliente HTTP para las llamadas salientes, con timeout, reintentos y circuit breaker,
  configurable por servicio externo y con una interfaz común.
- Implementación propia sobre `fetch`, sin dependencias nuevas.
- Ante un límite de peticiones (429 y `Retry-After`), el cliente espera lo que pide el servidor,
  con un tope, antes de reintentar.
- Los fallos de una llamada saliente se devuelven en formato RFC 9457 (RNF-19), sin detalles
  internos del servicio externo.
- Cada fallo, reintento y cambio de estado del circuito queda en el log, y se publican métricas
  en `/api/v1/metrics`.
- La petición del JWKS de Identidad pasa a usar el cliente, en sustitución de `fetchJwks`.

**Requisitos:** RNF-08. Toca además RNF-09 (claves de Identidad), RNF-10 (límites de GitHub,
solo la parte genérica), RNF-15 (métricas) y RNF-19 (errores).

## Fuera de alcance

- Las llamadas concretas a GitHub (G1 y siguientes), GitLab (G7) e Identidad para el plan (L1).
- La cuota propia de GitHub (cabeceras `x-ratelimit-*`) y el reparto de peticiones para no
  agotarla: se ve en G1.
- Obtener y renovar el token de servicio de Identidad (`client_credentials`).
- Cachear las respuestas de los servicios externos.
- Añadir los servicios externos a `/api/v1/health/ready`: son dependencias con circuit breaker.

## Acuerdos pendientes con otros microservicios

Ninguno. El cliente no cambia ningún contrato.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `base`: se añade el requisito de resiliencia en las llamadas salientes (RNF-08) y se revisa
  «RNF-09 Claves públicas de Identidad», cuya llamada pasa a tener reintentos y circuit breaker.

## Impact

- Código: un módulo nuevo del cliente en `src/`, `src/lib/identity-keys.ts`, `src/lib/metrics.ts`
  y, si hace falta un error nuevo, `src/lib/errors.ts`.
- API: ningún endpoint nuevo. `/api/v1/metrics` publica métricas nuevas.
- Dependencias: ninguna nueva.
- Documentación: `docs/desarrollo/base.md`, incluido el diagrama de las claves de Identidad si
  cambia el flujo.
