# Spec Delta

## ADDED Requirements

### Requirement: RNF-08 Tiempo de espera y reintentos en las llamadas salientes

Toda llamada a GitHub, GitLab o Identidad SHALL tener un tiempo máximo de espera por intento. Las lecturas (`GET` y `HEAD`) y las llamadas declaradas seguras de repetir SHALL reintentarse ante un error de red, un timeout o un 5xx, con esperas crecientes. El resto MUST NOT reintentarse. Por defecto son 5 s y 2 reintentos, configurables por servicio.

#### Scenario: Fallo puntual en una lectura

- **WHEN** una lectura falla por red, timeout o 5xx y el reintento responde bien
- **THEN** quien llama recibe la respuesta correcta, sin ver el fallo

#### Scenario: Reintentos agotados

- **WHEN** una lectura falla en el primer intento y en los 2 reintentos
- **THEN** la llamada termina con error y no se hacen más intentos

#### Scenario: Escritura no declarada segura

- **WHEN** un `POST`, `PUT`, `PATCH` o `DELETE` no declarado seguro falla
- **THEN** se hace un solo intento

#### Scenario: Escritura declarada segura

- **WHEN** un `POST` declarado seguro de repetir falla por red, timeout o 5xx
- **THEN** se reintenta igual que una lectura

#### Scenario: Respuesta 4xx

- **WHEN** el servicio externo responde un 4xx distinto de 429
- **THEN** no se reintenta y quien llama recibe la respuesta para interpretarla

### Requirement: RNF-08 Circuit breaker por servicio externo

Cada servicio externo SHALL tener su propio circuito. Por defecto se abre cuando fallan más del 50 % de los intentos de los últimos 60 s, con al menos 5 intentos; abierto, no se le llama durante 30 s. Después se permite un solo intento de prueba. Cuentan como fallo los errores de red, los timeouts y los 5xx. Los umbrales son configurables por servicio.

#### Scenario: El circuito se abre

- **WHEN** más del 50 % de al menos 5 intentos en 60 s fallan
- **THEN** las llamadas siguientes fallan al momento, sin contactar con el servicio

#### Scenario: Pocos intentos

- **WHEN** fallan 4 intentos y no ha habido más en los últimos 60 s
- **THEN** el circuito sigue cerrado

#### Scenario: El servicio se recupera

- **WHEN** pasan 30 s con el circuito abierto y el intento de prueba responde bien
- **THEN** el circuito se cierra

#### Scenario: El servicio sigue caído

- **WHEN** el intento de prueba falla
- **THEN** el circuito vuelve a abrirse otros 30 s

#### Scenario: Llamadas durante la prueba

- **WHEN** llegan más llamadas mientras el intento de prueba está en curso
- **THEN** fallan al momento, sin contactar con el servicio

#### Scenario: Un servicio no afecta a otro

- **WHEN** el circuito de GitHub está abierto
- **THEN** las llamadas a Identidad y a GitLab se hacen con normalidad

#### Scenario: Los 4xx de una organización no cortan a las demás

- **WHEN** las llamadas de una organización reciben 401, 404 o 429
- **THEN** no cuentan como fallo y las llamadas de las demás organizaciones se hacen con normalidad

### Requirement: RNF-08 Límite de peticiones del servicio externo

Ante un 429 con `Retry-After`, en una llamada que admite reintentos, el cliente SHALL esperar lo indicado y reintentar, dentro del número de reintentos, si la espera no supera un tope de 10 s por defecto, configurable por servicio. Si lo supera, o si el 429 no trae `Retry-After`, MUST NOT reintentar.

#### Scenario: Espera dentro del tope

- **WHEN** una lectura recibe 429 con `Retry-After` de 3 s
- **THEN** el cliente espera al menos 3 s y reintenta

#### Scenario: Espera mayor que el tope

- **WHEN** el 429 pide esperar más que el tope
- **THEN** la llamada falla al momento con 503 y la respuesta incluye ese `Retry-After`

#### Scenario: 429 sin Retry-After

- **WHEN** el servicio responde 429 sin `Retry-After`
- **THEN** la llamada falla al momento con 503, sin reintentar

### Requirement: RNF-19 Errores de las llamadas salientes

Cuando una llamada saliente falla definitivamente, la respuesta SHALL ser `problem+json` con 502 si el servicio externo responde con un 5xx o falla la conexión, 504 si se agota el tiempo de espera y 503 si el circuito está abierto o hay un límite de peticiones. MUST NOT revelar la URL, las credenciales ni el cuerpo de la respuesta externa. Las claves de Identidad siguen RNF-09.

#### Scenario: Respuesta errónea o sin conexión

- **WHEN** el último intento recibe un 5xx o no puede conectar
- **THEN** la respuesta es 502

#### Scenario: Tiempo agotado

- **WHEN** el último intento agota el tiempo de espera
- **THEN** la respuesta es 504

#### Scenario: Circuito abierto

- **WHEN** se intenta una llamada con el circuito abierto
- **THEN** la respuesta es 503

### Requirement: RNF-15 Registro y métricas de las llamadas salientes

El servicio SHALL escribir en el log cada intento fallido, cada reintento y cada cambio de estado de un circuito, con el id de correlación cuando haya una petición en curso y sin secretos. `/api/v1/metrics` SHALL publicar por servicio externo los intentos por resultado, los reintentos y el estado del circuito.

#### Scenario: Fallo registrado

- **WHEN** un intento falla durante una petición
- **THEN** el log indica el servicio, el motivo y el id de correlación, sin cabeceras de autorización ni parámetros de la URL

#### Scenario: Métricas del circuito

- **WHEN** un circuito se abre y se consultan las métricas
- **THEN** aparece ese servicio con el circuito abierto

## MODIFIED Requirements

### Requirement: RNF-09 Claves públicas de Identidad

El servicio MUST obtener las claves que verifican el JWT del JWKS de Identidad, por su `kid`, y conservarlas en caché. La petición SHALL esperar como máximo 2 s por intento, con 1 reintento y circuit breaker (RNF-08), y el servicio SHALL dejar un intervalo mínimo entre peticiones de claves. Si Identidad no responde, las claves en caché siguen siendo válidas mientras dure la caída.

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

#### Scenario: Fallo puntual de Identidad

- **WHEN** el primer intento de pedir las claves falla y el reintento responde bien
- **THEN** la petición continúa
