# Proposal

Issue de origen: [#4 · B4 · Bus de eventos con outbox](https://github.com/SBOMRadar/projects-service/issues/4)

## Why

El resto de microservicios se enteran de lo que pasa en Proyectos e ingesta por eventos (versión nueva, proyecto borrado...), y nosotros de cambios suyos (organización borrada, plan). Hoy no hay forma de publicar ni de consumir, y las issues que lo necesitan (I1, I4, I5 y los avisos de borrado y de correo) dependen de esta base común.

## What Changes

- Publicación de eventos con patrón outbox: un evento registrado no se pierde aunque el bus esté caído, y se publica cuando vuelve.
- Formato común según los acuerdos entre equipos: CloudEvents 1.0, exchange `sbom-radar.events` (topic, durable) y el tipo del evento como routing key.
- Consumo con cola propia del servicio: un evento repetido (mismo `source` e `id`) se procesa una sola vez y, si falla varias veces, pasa a la cola de fallidos (`<cola>.dlq`).
- Identificador de correlación en todos los eventos, en el atributo de extensión `correlationid` del sobre.
- Métricas en `/api/v1/metrics` de eventos pendientes, publicados y fallidos, y logs de publicación y consumo.

### Requisitos cubiertos

- **RNF-10**: los eventos publicados no se pierden aunque el bus esté caído, y los recibidos se procesan una sola vez.
- **RNF-14**: identificador de correlación en todas las peticiones y eventos (la parte de peticiones ya está en la spec viva; aquí se añade la de eventos).

La issue #4 cita RNF-09, que en el análisis funcional es la resiliencia de las llamadas externas (cubierta en B6). Se usa RNF-10.

### Fuera de alcance

- Los eventos de negocio: `version.created` (#30), `working_state.updated` (#34) y el resto de eventos del contrato con Vulnerabilidades, cada uno en su issue.
- Los consumidores reales, como `organization.deleted` (#33) o `subscription.changed` (#29). B4 solo entrega el mecanismo, probado con eventos de prueba.
- El catálogo de tipos de error (#41).

### Acuerdos pendientes con otros microservicios

- Proponer a los demás equipos `correlationid` como atributo de extensión de CloudEvents: los acuerdos comunes no dicen dónde va el identificador.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `base`: se añaden requisitos de publicación fiable de eventos (outbox), consumo idempotente con cola de fallidos, correlación en los eventos y observabilidad del bus.

## Impact

- Código nuevo en `src/infrastructure/` para el outbox, la publicación y el consumo; métricas en `src/lib/metrics.ts`.
- MongoDB: colecciones nuevas para los eventos pendientes y los ya procesados.
- Infraestructura: un bus AMQP como dependencia nueva (servicio en `docker-compose.yml`, variables de entorno y cliente en `package.json`). El producto concreto se decide en el diseño.
- Sin endpoints nuevos ni cambios incompatibles en la API.
