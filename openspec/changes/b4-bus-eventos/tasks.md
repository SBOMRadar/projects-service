# Tasks

Un commit por tarea, con sus tests y su documentación. Antes de marcar cada una: `npm run lint`,
`npm run typecheck`, `npm run format:check` y `npm test`.

## 1. Infraestructura

- [x] 1.1 Poner MongoDB como replica set de un nodo en `docker-compose.yml`, ajustar
      `MONGODB_URI` en `.env.example` y preparar la MongoDB en memoria con replica set para
      los tests. Verificar con un test de una transacción que confirma y otra que se deshace,
      y que el compose llega a sano. Actualizar MongoDB y Docker en `docs/desarrollo/base.md`.
- [x] 1.2 Añadir RabbitMQ 4.3 o superior al compose, `RABBITMQ_URL` a `.env.example`,
      `amqplib` a las dependencias y el arranque de RabbitMQ con Testcontainers para los
      tests. Verificar con un test que publica y lee un mensaje, en local y en el CI.
      Documentar en `base.md` cómo levantarlo, su panel y que los tests necesitan Docker.

## 2. Publicar

- [x] 2.1 Crear el sobre CloudEvents (`id`, `source`, `type`, `time`, `correlationid`) y el
      registro del evento en `outbox` dentro de una transacción. Tests: se guardan los dos o
      ninguno, correlación de la petición y correlación nueva sin petición. Documentar en
      `base.md` cómo registrar un evento.
- [x] 2.2 Crear la conexión a RabbitMQ con reconexión y declaración del exchange
      `sbom-radar.events`. Tests: arranca con el bus caído y se reconecta solo cuando vuelve.
      Documentarlo en `base.md`.
- [x] 2.3 Crear el relay: cada 3 segundos, del más antiguo al más reciente, publica con
      confirmación, marca como publicado y borra por TTL al día. Tests: publicación en menos
      de 10 s, bus caído y recuperado, reinicio con pendientes, envío sin confirmar y sobre
      recibido correcto. Documentarlo en `base.md`.

## 3. Consumir

- [x] 3.1 Declarar `projects.events` (quorum) y `projects.events.dlq`, con el registro de
      procesamientos por tipo y sus bindings; mensajes no válidos y de tipo desconocido,
      directos a la DLQ. Tests de cada caso, del procesamiento con su `correlationid`, sin
      él o no válido, y del evento publicado con el servicio apagado. Documentar en `base.md`
      cómo registrar un procesamiento.
- [x] 3.2 Añadir la idempotencia: `processed_events` en la misma transacción que los
      efectos, con TTL de 24 horas. Tests: repetido, dos copias a la vez, fallo que no queda
      marcado y corte a mitad. Documentarlo en `base.md`.
- [x] 3.3 Añadir los reintentos: 5 intentos con esperas de 5, 10, 15 y 20 s usando
      `basic.reject`, y paso a la DLQ sin pérdidas. Tests con esperas cortas: fallo pasajero,
      intentos agotados con su número exacto y siguientes eventos sin bloquear. Documentarlo
      en `base.md`.

## 4. Arranque y visibilidad

- [ ] 4.1 Arrancar relay y consumidor con la API (`instrumentation.ts`) y pararlos al
      apagarla; sin `RABBITMQ_URL`, avisar y no arrancar. Tests: `ready` responde 200 con el
      bus caído y la API atiende sin él. Verificar con `docker compose up` que un evento de
      prueba va del outbox a la cola. Actualizar Variables de entorno en `base.md`.
- [ ] 4.2 Publicar en `/api/v1/metrics` los pendientes, publicaciones y consumos por
      resultado, y escribir en el log los fallos y envíos a la DLQ sin `data` ni secretos.
      Tests de las métricas y del contenido del log. Actualizar Métricas y Logs en `base.md`.
- [ ] 4.3 Añadir a `base.md` el diagrama del recorrido de un evento (el tipo se decide con
      el equipo al hacerlo). Verificar que el bloque Mermaid se ve bien y coincide con el
      código.

## Workflow follow-up

- Proponer a los demás equipos `correlationid`, `source` y quién despliega el RabbitMQ compartido.
- Corregir en la issue #4 la referencia RNF-09 por RNF-10.
- Archivar el change y abrir el PR con «Closes #4».
