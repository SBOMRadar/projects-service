# Design

## Context

Ver `proposal.md` (motivación) y `specs/base/spec.md` (comportamiento).

- El servicio es un único proceso Next.js usado como API, empaquetado como `standalone`. No hay tareas en segundo plano.
- MongoDB funciona hoy como servidor suelto, sin transacciones. Los tests usan `mongodb-memory-server`.
- Ya existen el id de correlación de la petición (`request-context`), el registro de métricas y la conexión perezosa a MongoDB.
- Los acuerdos comunes fijan exchange `sbom-radar.events` (topic, durable), CloudEvents 1.0, descarte por `id` y cola `<cola>.dlq`.

## Goals / Non-Goals

**Goals:**

- Un mecanismo reutilizable: registrar un evento dentro de una transacción y asociar un procesamiento a un tipo de evento.
- Que las issues siguientes publiquen y consuman sin conocer AMQP.

**Non-Goals:**

- Eventos de negocio y consumidores reales.
- Garantizar el orden de entrega.
- Evitar duplicados al publicar cuando haya varias copias del servicio.

## Decisions

### RabbitMQ 4.3 o superior con `amqplib`

RabbitMQ frente a LavinMQ: es más conocido y documentado, y el bus lo comparten todos los equipos.

`amqplib` frente a `rabbitmq-client` o `amqp-connection-manager`: es la más usada y deja ver cada paso de AMQP. Para reconectar se usa su recuperación integrada (desde la versión 2), con esperas crecientes de 1 s hasta 30 s; tras cada conexión se vuelven a declarar exchange, colas, bindings y consumidor. Se descarta programar la reconexión: más código y más casos raros que probar.

### Outbox escrito en una transacción

El cambio de negocio y el evento (colección `outbox`) se escriben en la misma transacción. La alternativa, guardar el evento dentro del documento que cambia, evita el replica set, pero obliga al relay a recorrer muchas colecciones y pierde el evento si el documento se borra.

Consecuencias: MongoDB pasa a ser un replica set de un nodo (en `docker-compose.yml`, con su inicialización) y los tests con transacciones usan la variante de replica set de la MongoDB en memoria.

El evento se guarda ya completo, con su `id` (UUID), `time` y `correlationid` (el de la petición en curso o uno nuevo). Así un reenvío es idéntico al original.

### Relay y consumidor dentro del proceso de la API

Arrancan una vez, al arrancar el servidor (`instrumentation.ts`, solo en el runtime de Node). Un worker aparte aislaría la carga, pero Next no lo compila y añade un paso de build y otro servicio. El código del bus queda separado de las rutas para poder moverlo más adelante.

Si falta `RABBITMQ_URL`, no arrancan y se avisa en el log: la API funciona y los eventos quedan pendientes.

### Polling cada 3 segundos

El relay lee los pendientes, del más antiguo al más reciente, publica cada uno como mensaje persistente con confirmación del bus (con tiempo máximo de espera) y lo marca como publicado. La siguiente vuelta empieza 3 segundos después de acabar la anterior, así no se solapan, y un error no detiene el bucle.

Se descartan los change streams: exigen guardar por dónde iban y no eliminan la necesidad de reintentar los pendientes.

Los publicados se borran solos 1 día después (índice TTL sobre la fecha de publicación). Los pendientes no caducan.

Con varias copias no se bloquean los eventos: podrían publicarse dos veces y el consumidor descarta el repetido.

### Contrato del mensaje (afecta a otros microservicios)

- Sobre CloudEvents 1.0 en JSON, routing key igual a `type`.
- `source`: `projects-service`.
- `correlationid` como atributo de extensión: se lee sin abrir `data` y no cambia los datos de cada evento.

### Una sola cola, `projects.events`

Con su `projects.events.dlq`. Con nuestro volumen no se espera que un tipo de evento atasque a otro. Se descarta una cola por origen; pasar a ella más adelante es declarar colas y mover bindings. Cada tipo con procesamiento registrado añade su binding.

### Reintentos contados por RabbitMQ

La cola es de tipo quorum, con límite de entregas para un total de 5 intentos y reintento retardado de 5, 10, 15 y 20 segundos.

- Un fallo se devuelve con `basic.reject` (`requeue=true`). `basic.nack` no cuenta para el límite desde la 4.3.
- Un mensaje no válido o de tipo desconocido se rechaza con `requeue=false` y va a la DLQ.
- El paso a la DLQ se configura para que no pierda mensajes (dead lettering «at-least-once»).

Se descartan contar en nuestro código (la cuenta se pierde al reiniciar) y una cola de espera (más piezas).

### Idempotencia en la misma transacción que los efectos

El par `source` + `id` del evento (CloudEvents solo exige que el `id` sea único dentro de cada `source`) se inserta en `processed_events` dentro de la misma transacción que los cambios del procesamiento, como recomienda la teoría (L08). Si ya existe, el mensaje se confirma sin hacer nada; si algo falla, no queda marcado. Las marcas caducan a las 24 horas (índice TTL): un repetido llega normalmente en segundos o minutos.

El procesamiento recibe la sesión de la transacción y se ejecuta con el `correlationid` del evento.

### Métricas

Eventos pendientes (se cuentan al consultar las métricas), publicaciones por resultado y consumos por resultado (procesado, repetido, fallido, a la DLQ).

### Pruebas con Testcontainers

Los tests del bus arrancan un RabbitMQ real en Docker, necesario para probar reintentos, DLQ y caídas. La lógica que no necesita broker se prueba sin él. Se descartan un RabbitMQ levantado a mano y probar solo con un bus simulado.

## Risks / Trade-offs

- La recuperación de `amqplib` es reciente → tests que paran y reanudan el broker.
- Un PaaS que duerma o sea serverless detiene relay y consumidor → desplegar en un contenedor siempre activo.
- El bus descarta sin avisar lo que no tiene ninguna cola enlazada → los consumidores deben arrancar antes de dar por integrado un evento.
- Si MongoDB está caído más de unos 50 segundos, los eventos que lleguen agotan sus 5 intentos y van a la DLQ aunque sean correctos → no se pierden y se devuelven a la cola a mano desde RabbitMQ; se descarta por ahora pausar el consumidor.
- Un repetido de más de 24 horas se procesaría de nuevo → los procesamientos prefieren operaciones idempotentes.
- Los efectos fuera de MongoDB (llamadas a otros servicios) no los protege la transacción → quien los añada debe hacerlos idempotentes.
- Cambiar los argumentos de una cola ya creada da error → borrarla y volver a declararla.
- Los tests necesitan Docker y tardan más → solo los del bus usan el contenedor.

## Migration Plan

1. Reiniciar el entorno local con el nuevo `docker-compose.yml` (los datos se conservan).
2. Añadir `RABBITMQ_URL` y ajustar `MONGODB_URI` en `.env` y `.env.local`.
3. Para volver atrás basta revertir el PR; las colecciones nuevas se pueden borrar.

## Open Questions

Acuerdos con los demás equipos, que no cambian las tareas:

- Quién despliega el RabbitMQ compartido (versión 4.3 o superior) y con qué usuarios.
- Confirmar `correlationid` y el formato de `source`.
