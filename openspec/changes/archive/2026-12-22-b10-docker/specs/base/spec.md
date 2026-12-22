## ADDED Requirements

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
- **THEN** no contiene ficheros `.env` ni valores de secretos como la clave pública del JWT o los secretos de los webhooks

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
