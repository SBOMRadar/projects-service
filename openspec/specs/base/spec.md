# base Specification

## Purpose

Reglas transversales de la API del microservicio de proyectos e ingesta: autenticación con el JWT de Identidad, aislamiento por organización, formato común de errores, identificador de correlación, versionado con documentación OpenAPI, y endpoints de salud y métricas. El resto de capacidades se construyen sobre ellas.

## Requirements

### Requirement: RNF-01 Autenticación con el JWT de Identidad

Toda petición a `/api/v1` MUST llevar un JWT de Identidad válido en la cabecera `Authorization: Bearer`, salvo las rutas de salud, las métricas, el documento OpenAPI, los webhooks, las peticiones `OPTIONS` y las rutas que no existen (404). El token se valida de forma local: firma `RS256`, `iss` y `aud`, y debe incluir `sub` (id del usuario), `org` (su organización), `org_role` (su rol) y una fecha de expiración.

#### Scenario: Token válido

- **WHEN** llega una petición con un token con firma `RS256` válida, no caducado, con el `iss` configurado, `aud` igual a `sbom-radar`, `sub`, `org` y un `org_role` conocido
- **THEN** la petición continúa y el usuario, su organización y su rol quedan disponibles para el resto del tratamiento

#### Scenario: Sin token

- **WHEN** llega una petición a una ruta protegida sin cabecera `Authorization`
- **THEN** la respuesta es 401

#### Scenario: Token mal formado o con firma inválida

- **WHEN** el token está mal formado, tiene una firma que no se puede verificar o usa un algoritmo distinto de `RS256` (incluido `none`)
- **THEN** la respuesta es 401

#### Scenario: Token caducado

- **WHEN** el token tiene la fecha de expiración superada
- **THEN** la respuesta es 401

#### Scenario: Token sin fecha de caducidad

- **WHEN** el token tiene firma válida pero no incluye fecha de expiración
- **THEN** la respuesta es 401

#### Scenario: Token sin sub o sin org_id

- **WHEN** el token tiene firma válida pero le falta `sub` u `org`, aunque traiga `org_id`
- **THEN** la respuesta es 401

#### Scenario: Token sin kid

- **WHEN** la cabecera del token no incluye `kid`
- **THEN** la respuesta es 401

#### Scenario: Token sin rol o con un rol desconocido

- **WHEN** el token tiene firma válida pero no incluye `org_role`, o su valor no es `OWNER`, `ADMIN`, `COMPLIANCE_OFFICER`, `DEVELOPER` ni `VIEWER`
- **THEN** la respuesta es 401

#### Scenario: Emisor o audiencia incorrectos

- **WHEN** al token le falta `iss` o `aud`, el `iss` no es el configurado o el `aud` no es `sbom-radar` (por ejemplo, un token de servicio dirigido a otro microservicio)
- **THEN** la respuesta es 401

#### Scenario: Rutas exentas de autenticación

- **WHEN** llega, sin token, una petición a salud, métricas, documento OpenAPI, un webhook, un `OPTIONS` o una ruta que no existe
- **THEN** no se rechaza por falta de autenticación

### Requirement: RNF-02 Aislamiento entre organizaciones

Un usuario MUST acceder solo a los datos de la organización indicada en su token. Pedir un recurso de otra organización SHALL devolver 404, igual que si no existiera. La organización se obtiene siempre del token, nunca de la petición.

#### Scenario: Recurso de la propia organización

- **WHEN** un usuario pide un recurso que pertenece a su organización
- **THEN** la respuesta es 200 con el recurso

#### Scenario: Recurso de otra organización

- **WHEN** un usuario pide un recurso que existe pero pertenece a otra organización
- **THEN** la respuesta es 404, indistinguible de la de un recurso inexistente

#### Scenario: Listado acotado a la organización

- **WHEN** un usuario lista recursos y existen también recursos de otras organizaciones
- **THEN** la respuesta contiene únicamente los de su organización

#### Scenario: Organización indicada en la petición

- **WHEN** la petición incluye un identificador de organización distinto al del token, en la ruta, la query o el cuerpo
- **THEN** se ignora y se aplica la organización del token

### Requirement: RNF-14 Identificador de correlación

Cada petición SHALL tener un identificador de correlación en la cabecera `X-Correlation-Id`. Si la petición lo trae y es válido se conserva; si falta o no es válido se genera uno. La respuesta siempre lo devuelve en la misma cabecera.

#### Scenario: Identificador recibido

- **WHEN** llega una petición con `X-Correlation-Id` válido
- **THEN** la respuesta devuelve ese mismo valor en `X-Correlation-Id`

#### Scenario: Identificador ausente

- **WHEN** llega una petición sin `X-Correlation-Id`
- **THEN** se genera uno nuevo y la respuesta lo devuelve en `X-Correlation-Id`

#### Scenario: Identificador no válido

- **WHEN** el valor recibido es demasiado largo o contiene caracteres no permitidos
- **THEN** se descarta, se genera uno nuevo y la respuesta devuelve el generado

#### Scenario: Identificador en los errores

- **WHEN** una petición termina en error
- **THEN** el cuerpo del error incluye el identificador de correlación de esa petición

### Requirement: RNF-15 Salud y métricas

La API SHALL exponer sin autenticación `/api/v1/health/live`, que indica que el proceso responde, y `/api/v1/health/ready`, que indica si puede atender peticiones y comprueba MongoDB. También SHALL exponer `/api/v1/metrics` en formato Prometheus.

#### Scenario: Servicio vivo

- **WHEN** se consulta `/api/v1/health/live` y el proceso está en marcha
- **THEN** la respuesta es 200, aunque MongoDB no esté disponible

#### Scenario: Servicio listo

- **WHEN** se consulta `/api/v1/health/ready` y MongoDB responde
- **THEN** la respuesta es 200

#### Scenario: Base de datos no disponible

- **WHEN** se consulta `/api/v1/health/ready` y MongoDB no responde
- **THEN** la respuesta es 503

#### Scenario: Métricas de peticiones

- **WHEN** Prometheus consulta `/api/v1/metrics`
- **THEN** la respuesta está en formato Prometheus e incluye el número de peticiones por ruta, método y estado, y su duración

#### Scenario: La ruta se mide por su patrón

- **WHEN** se hacen peticiones a una ruta con parámetros, como `/api/v1/projects/42` y `/api/v1/projects/43`
- **THEN** se cuentan en una única serie con la ruta `/api/v1/projects/{id}`

#### Scenario: Las rutas desconocidas se agrupan

- **WHEN** llegan peticiones a muchas rutas distintas que no existen
- **THEN** se cuentan todas en una única serie con la ruta `unmatched`

#### Scenario: Las consultas de operación no se miden

- **WHEN** Prometheus consulta `/api/v1/metrics` o el orquestador consulta las rutas de salud
- **THEN** esas peticiones no aparecen en las métricas de peticiones, que reflejan solo el uso real del servicio

### Requirement: RNF-17 API versionada y documentada con OpenAPI

Todos los endpoints de negocio MUST colgar de `/api/v1`. La API SHALL servir sin autenticación su documento OpenAPI en `/api/v1/openapi.json`, que describe los endpoints, la seguridad con JWT y los errores.

#### Scenario: Documento OpenAPI disponible

- **WHEN** se consulta `/api/v1/openapi.json` sin token
- **THEN** la respuesta es 200 con un documento OpenAPI válido que declara la seguridad con JWT y el formato de error

#### Scenario: Ruta desconocida

- **WHEN** se pide una ruta que no existe bajo `/api/v1`
- **THEN** la respuesta es 404 con el formato de error común

### Requirement: RNF-19 Errores en formato RFC 9457

Toda respuesta de error SHALL usar `application/problem+json` según RFC 9457, con `type`, `title`, `status`, `detail` e `instance`, y el identificador de correlación. Los errores no controlados no MUST revelar detalles internos.

#### Scenario: Error de validación

- **WHEN** una petición tiene datos inválidos
- **THEN** la respuesta es 400 con formato problem+json e indica qué campos fallan

#### Scenario: Error no controlado

- **WHEN** ocurre un fallo inesperado al tratar la petición
- **THEN** la respuesta es 500 con formato problem+json, sin trazas ni mensajes internos

#### Scenario: Método no permitido

- **WHEN** se usa un método HTTP no admitido en una ruta existente
- **THEN** la respuesta es 405 con formato problem+json

#### Scenario: Errores de autenticación y de recurso

- **WHEN** la respuesta es un 401 o un 404 de los demás requisitos
- **THEN** su cuerpo usa también el formato problem+json

### Requirement: RNF-16 Registro de auditoría

El servicio MUST disponer de un registro de auditoría común, con un único formato, en el que cualquier funcionalidad deje constancia de las acciones importantes. Cada registro SHALL incluir quién (`sub` del token), organización, acción, tipo e id de la entidad, fecha e identificador de correlación, tomados siempre de la petición autenticada. La acción SHALL pertenecer a un conjunto cerrado definido por el servicio.

#### Scenario: Registro completo de una acción

- **WHEN** una funcionalidad registra una acción permitida sobre una entidad durante una petición autenticada
- **THEN** se guarda un registro con el `sub` del usuario, su organización, la acción, el tipo y el id de la entidad, la fecha y el identificador de correlación de esa petición

#### Scenario: Registro sin detalles

- **WHEN** se registra una acción sin indicar detalles
- **THEN** el registro se guarda igualmente, sin ellos

#### Scenario: Registro con detalles

- **WHEN** se registra una acción indicando detalles
- **THEN** el registro guarda esos detalles junto con el resto de campos; el servicio no guarda por sí mismo el valor anterior y posterior del cambio

#### Scenario: Registro acotado a la organización del token

- **WHEN** se registra una acción durante una petición de un usuario de la organización A
- **THEN** el registro pertenece a la organización A y no se puede asignar a otra organización

#### Scenario: Registros de otra organización no accesibles

- **WHEN** se leen registros de auditoría en nombre de un usuario de la organización A
- **THEN** solo se obtienen registros de la organización A

#### Scenario: Acción fuera del conjunto permitido

- **WHEN** se intenta registrar una acción que no pertenece al conjunto de acciones definido por el servicio
- **THEN** el registro no se guarda

#### Scenario: Fallo al guardar el registro

- **WHEN** el guardado de un registro falla (por ejemplo, la base de datos no responde)
- **THEN** la acción auditada continúa con normalidad, y el fallo queda anotado en el log y contado en una métrica

### Requirement: RNF-16 Consulta del registro de auditoría

El servicio MUST permitir consultar el registro de auditoría con un listado paginado, ordenado de más reciente a más antiguo, que admita filtros por usuario, acción, tipo de entidad, id de entidad y rango de fechas. La consulta SHALL devolver solo registros de la organización del token, que se obtiene siempre del token y nunca de la petición. Solo los roles `OWNER`, `ADMIN` y `COMPLIANCE_OFFICER` pueden consultarla.

#### Scenario: Listado sin filtros

- **WHEN** un usuario con un rol permitido consulta la auditoría sin filtros
- **THEN** la respuesta es 200 con los registros de su organización, del más reciente al más antiguo, junto con el total de registros y el tamaño y el desplazamiento de página aplicados

#### Scenario: Paginación

- **WHEN** un usuario consulta la auditoría indicando tamaño y desplazamiento de página
- **THEN** la respuesta contiene solo la porción pedida, y el total sigue siendo el de todos los registros que cumplen la consulta

#### Scenario: Filtro por usuario

- **WHEN** un usuario consulta la auditoría filtrando por un usuario
- **THEN** solo se devuelven los registros realizados por ese usuario

#### Scenario: Filtro por acción

- **WHEN** un usuario consulta la auditoría filtrando por una acción
- **THEN** solo se devuelven los registros de esa acción

#### Scenario: Filtro por entidad

- **WHEN** un usuario consulta la auditoría filtrando por tipo de entidad y por id de entidad
- **THEN** solo se devuelven los registros de esa entidad

#### Scenario: Rango de fechas inclusivo

- **WHEN** un usuario consulta la auditoría indicando una fecha de inicio y una de fin
- **THEN** se devuelven los registros cuya fecha es igual o posterior a la de inicio e igual o anterior a la de fin, incluidos los que tienen exactamente una de las dos fechas

#### Scenario: Filtros combinados

- **WHEN** un usuario consulta la auditoría con varios filtros a la vez
- **THEN** solo se devuelven los registros que cumplen todos ellos

#### Scenario: Sin resultados

- **WHEN** ningún registro de la organización cumple la consulta
- **THEN** la respuesta es 200 con una lista vacía y total 0

#### Scenario: Solo la organización del token

- **WHEN** existen registros de la organización A y de la B, y un usuario de la A consulta la auditoría
- **THEN** solo se devuelven registros de la A

#### Scenario: Filtrar por algo de otra organización

- **WHEN** un usuario de la organización A filtra por un usuario o una entidad que solo tiene registros en la organización B
- **THEN** la respuesta es 200 con una lista vacía y total 0, indistinguible de la de un filtro sin coincidencias

#### Scenario: Organización indicada en la petición

- **WHEN** la petición incluye una organización distinta de la del token como parámetro de consulta
- **THEN** se ignora y solo se devuelven registros de la organización del token

#### Scenario: Filtro mal formado

- **WHEN** la consulta incluye una fecha que no es válida o un rango cuya fecha de inicio es posterior a la de fin
- **THEN** la respuesta es 400 en formato `problem+json`, con los campos inválidos

#### Scenario: Paginación fuera de límites

- **WHEN** la consulta indica un tamaño de página menor que 1 o mayor que 100, o un desplazamiento negativo
- **THEN** la respuesta es 400 en formato `problem+json`, con los campos inválidos

#### Scenario: Sin token

- **WHEN** se consulta la auditoría sin un token válido
- **THEN** la respuesta es 401

#### Scenario: Roles permitidos

- **WHEN** consulta la auditoría un usuario con rol `OWNER`, `ADMIN` o `COMPLIANCE_OFFICER`
- **THEN** la respuesta es 200 con los registros de su organización

#### Scenario: Rol sin permiso

- **WHEN** consulta la auditoría un usuario con rol `DEVELOPER` o `VIEWER`
- **THEN** la respuesta es 403 en formato `problem+json`, sin ningún registro

### Requirement: RNF-21 Empaquetado y ejecución como contenedor

El servicio SHALL poder construirse como una imagen Docker y ejecutarse como contenedor configurado solo con variables de entorno, sin ningún secreto dentro de la imagen. El repositorio SHALL incluir un docker compose que ejecute el servicio y MongoDB como servicios independientes para desarrollo local.

#### Scenario: Construcción de la imagen

- **WHEN** se construye la imagen desde el repositorio
- **THEN** la construcción termina sin errores y la imagen resultante arranca el servicio sin dependencias de desarrollo ni código de pruebas

#### Scenario: La misma imagen en distintos entornos

- **WHEN** se arranca la misma imagen con valores distintos de las variables de entorno, como `MONGODB_URI` o `LOG_LEVEL`
- **THEN** el servicio usa los valores recibidos en cada arranque, sin necesidad de construir otra imagen

#### Scenario: La imagen no contiene secretos

- **WHEN** se inspecciona el contenido de la imagen
- **THEN** no contiene ficheros `.env` ni valores de secretos como la clave privada de la GitHub App o los secretos de los webhooks

#### Scenario: Healthcheck del contenedor

- **WHEN** Docker comprueba la salud del contenedor
- **THEN** consulta `/api/v1/health/live` y lo marca como sano si responde 200, aunque MongoDB no esté disponible

#### Scenario: MongoDB no disponible al arrancar

- **WHEN** el contenedor arranca y MongoDB no responde
- **THEN** el contenedor sigue en marcha y sano, `/api/v1/health/live` responde 200 y `/api/v1/health/ready` responde 503

#### Scenario: Servicio y MongoDB con docker compose

- **WHEN** se ejecuta `docker compose up` con un `.env` válido
- **THEN** arrancan el servicio y MongoDB, y `/api/v1/health/ready` responde 200 en el puerto publicado del servicio

#### Scenario: Servicio y MongoDB por separado

- **WHEN** se levanta con docker compose solo el servicio, con `MONGODB_URI` apuntando a una MongoDB externa, o solo MongoDB
- **THEN** cada uno arranca sin necesitar al otro en el compose, y el servicio funciona contra la MongoDB externa

#### Scenario: Persistencia de los datos de MongoDB

- **WHEN** se recrea el contenedor de MongoDB del compose
- **THEN** los datos guardados antes se conservan, porque viven en un volumen

### Requirement: RNF-09 Claves públicas de Identidad

El servicio MUST obtener las claves que verifican el JWT del JWKS de Identidad, por su `kid`, y conservarlas en caché. La llamada SHALL tener un tiempo máximo de espera, y el servicio SHALL dejar un intervalo mínimo entre peticiones de claves. Si Identidad no responde, las claves en caché siguen siendo válidas mientras dure la caída.

#### Scenario: Clave en caché

- **WHEN** llega un token cuyo `kid` corresponde a una clave en caché
- **THEN** la petición continúa

#### Scenario: Clave rotada

- **WHEN** llega un token con un `kid` que no está en caché y el JWKS lo publica
- **THEN** el servicio vuelve a pedir las claves y la petición continúa, sin reiniciar

#### Scenario: Clave que Identidad no publica

- **WHEN** llega un token con un `kid` desconocido y el JWKS responde sin él
- **THEN** la respuesta es 401

#### Scenario: Clave retirada

- **WHEN** Identidad deja de publicar una clave y el JWKS responde
- **THEN** como mucho 10 minutos después, los tokens firmados con ella reciben 401

#### Scenario: Muchos kid desconocidos seguidos

- **WHEN** llegan tokens con `kid` desconocidos antes de que pase el intervalo mínimo desde la última petición de claves
- **THEN** no se vuelve a llamar a Identidad, y la respuesta es 401 si esa petición fue bien o 503 si falló

#### Scenario: Identidad caída con la clave en caché

- **WHEN** el JWKS no responde y llega un token cuyo `kid` está en caché
- **THEN** la petición continúa, por mucho tiempo que lleve caído

#### Scenario: Identidad caída sin la clave

- **WHEN** el JWKS no responde y llega un token cuyo `kid` no está en caché, por ejemplo tras arrancar el servicio
- **THEN** la respuesta es 503 en formato `problem+json`, sin detalles internos

#### Scenario: Identidad se recupera

- **WHEN** el JWKS vuelve a responder después de una caída
- **THEN** los tokens con claves nuevas se aceptan sin reiniciar el servicio
