# Spec Delta

## ADDED Requirements

### Requirement: RNF-10 Publicación fiable de eventos

El servicio MUST registrar cada evento a publicar junto con el cambio que lo provoca, de forma que se guarden los dos o ninguno. Los eventos registrados MUST publicarse aunque el bus esté caído o el servicio se reinicie. Con el bus disponible, un evento SHALL publicarse en un máximo de 10 segundos.

#### Scenario: Publicación con el bus disponible

- **WHEN** se guarda un cambio que genera un evento y el bus está disponible
- **THEN** el evento llega al bus en un máximo de 10 segundos

#### Scenario: Bus caído

- **WHEN** se guarda un cambio que genera un evento y el bus no está disponible
- **THEN** la operación termina correctamente y el evento queda pendiente

#### Scenario: El bus se recupera

- **WHEN** el bus vuelve a estar disponible y hay eventos pendientes
- **THEN** se publican todos sin intervención manual, por muchos intentos que hayan fallado antes

#### Scenario: Reinicio con eventos pendientes

- **WHEN** el servicio se reinicia con eventos sin publicar
- **THEN** los publica después de arrancar

#### Scenario: El cambio no se guarda

- **WHEN** falla el guardado del cambio
- **THEN** no se publica ningún evento

#### Scenario: El bus no confirma la recepción

- **WHEN** el servicio envía un evento y no recibe la confirmación del bus
- **THEN** el evento sigue pendiente y se vuelve a enviar con el mismo `id`

### Requirement: RNF-10 Formato de los eventos

Los eventos publicados SHALL seguir CloudEvents 1.0, con `id` único, `source`, `specversion` y `type`. Se MUST publicar en el exchange `sbom-radar.events`, de tipo topic y durable, usando el `type` como routing key, y de forma que sobrevivan a un reinicio del bus.

#### Scenario: Sobre y destino del evento

- **WHEN** se publica un evento de un tipo dado
- **THEN** llega a `sbom-radar.events` con ese tipo como routing key y un sobre CloudEvents 1.0 válido

#### Scenario: Reinicio del bus

- **WHEN** el bus se reinicia con un evento entregado a una cola durable y aún sin consumir
- **THEN** el evento sigue en la cola

### Requirement: RNF-14 Correlación en los eventos

Todo evento publicado SHALL llevar el identificador de correlación en el atributo de extensión `correlationid`. Al procesar un evento recibido, el servicio MUST usar su `correlationid` en los logs y en los eventos que genere.

#### Scenario: Evento originado por una petición

- **WHEN** una petición con un identificador de correlación genera un evento
- **THEN** el evento lleva ese identificador en `correlationid`, aunque se publique más tarde

#### Scenario: Evento sin petición de origen

- **WHEN** se genera un evento fuera de una petición y sin un evento de origen
- **THEN** lleva un identificador de correlación nuevo

#### Scenario: Evento recibido con correlación

- **WHEN** se procesa un evento que trae `correlationid`
- **THEN** los logs del procesamiento y los eventos derivados usan ese mismo identificador

#### Scenario: Evento recibido sin correlación

- **WHEN** llega un evento válido sin `correlationid` o con uno no válido
- **THEN** se procesa igualmente con un identificador nuevo

### Requirement: RNF-10 Consumo idempotente

El servicio SHALL consumir los eventos desde una cola propia y durable. Un evento cuyo par `source` e `id` se procesó correctamente en las últimas 24 horas MUST descartarse sin repetir sus efectos, también después de un reinicio. Un evento cuyo procesamiento falla MUST NOT darse por procesado.

#### Scenario: Evento nuevo

- **WHEN** llega a la cola un evento con un `source` e `id` no procesados
- **THEN** se procesa una vez y se retira de la cola

#### Scenario: Evento repetido

- **WHEN** llega de nuevo, antes de 24 horas, un evento ya procesado correctamente
- **THEN** se retira de la cola sin repetir sus efectos

#### Scenario: Repetidos a la vez

- **WHEN** dos copias del mismo evento se entregan al mismo tiempo
- **THEN** sus efectos se aplican una sola vez

#### Scenario: El servicio se detiene a mitad

- **WHEN** el servicio se detiene mientras procesa un evento
- **THEN** el evento se vuelve a entregar y se procesa sin efectos duplicados

#### Scenario: Servicio apagado

- **WHEN** se publica un evento al que la cola está suscrita mientras el servicio está apagado
- **THEN** el servicio lo procesa al arrancar

### Requirement: RNF-10 Cola de fallidos

Un evento cuyo procesamiento falla SHALL reintentarse hasta un total de 5 intentos; agotados, MUST moverse a la cola de fallidos `<cola>.dlq`. Un mensaje que no es un CloudEvent 1.0 válido, o cuyo `type` el servicio no sabe procesar, MUST ir directamente a ella. Ningún mensaje MUST perderse ni bloquear a los siguientes indefinidamente.

#### Scenario: Fallo pasajero

- **WHEN** el procesamiento falla y un intento posterior, antes del quinto incluido, tiene éxito
- **THEN** el evento se da por procesado y no llega a la cola de fallidos

#### Scenario: Intentos agotados

- **WHEN** el procesamiento de un evento falla 5 veces
- **THEN** el evento queda en `<cola>.dlq` y el resto se sigue procesando

#### Scenario: Mensaje no válido

- **WHEN** llega un mensaje que no es JSON o al que le falta `id`, `source`, `specversion` o `type`
- **THEN** va a `<cola>.dlq` sin reintentos y sin ejecutar ningún procesamiento

#### Scenario: Tipo sin procesamiento

- **WHEN** llega un CloudEvent válido con un `type` que el servicio no sabe procesar
- **THEN** va a `<cola>.dlq` sin reintentos y el log indica su `id` y su `type`

### Requirement: RNF-10 Funcionamiento sin el bus

La caída del bus MUST NOT impedir que la API atienda peticiones: `/api/v1/health/ready` no depende de él. El servicio SHALL reconectarse solo cuando el bus vuelva.

#### Scenario: Servicio listo sin bus

- **WHEN** se consulta `/api/v1/health/ready` con MongoDB disponible y el bus caído
- **THEN** la respuesta es 200

#### Scenario: Arranque sin bus

- **WHEN** el servicio arranca con el bus caído
- **THEN** la API atiende peticiones con normalidad

#### Scenario: Reconexión del consumo

- **WHEN** el bus vuelve tras una caída
- **THEN** el servicio vuelve a consumir de su cola sin reiniciarse

### Requirement: RNF-15 Registro y métricas de los eventos

`/api/v1/metrics` SHALL publicar los eventos pendientes de publicar, los publicados y los fallidos, tanto al publicar como al consumir. El servicio SHALL escribir en el log las publicaciones fallidas, los intentos fallidos de consumo y los envíos a la cola de fallidos, con el id de correlación cuando exista, sin secretos ni el contenido del evento.

#### Scenario: Eventos pendientes visibles

- **WHEN** el bus está caído, se generan eventos y se consultan las métricas
- **THEN** el número de pendientes refleja los eventos sin publicar

#### Scenario: Envío a la cola de fallidos

- **WHEN** un evento se mueve a la cola de fallidos
- **THEN** aumenta la métrica de fallidos y el log indica el `id`, el tipo, el motivo y el id de correlación, sin el campo `data`
