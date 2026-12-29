# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
