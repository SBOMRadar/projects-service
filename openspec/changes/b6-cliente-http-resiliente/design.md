# Design

## Context

La única llamada saliente es `fetchJwks` (`src/lib/identity-keys.ts`), con
`AbortSignal.timeout`. Los errores son subclases de `AppError` que `toProblemResponse` convierte
a RFC 9457, y las métricas viven en un registro único en `globalThis` (`src/lib/metrics.ts`).
Los requisitos están en `specs/base/spec.md`; la motivación, en `proposal.md`.

## Goals / Non-Goals

**Goals:**

- Una interfaz parecida a `fetch`, para que G1, G7 y L1 solo declaren su servicio y sus ajustes.
- Lógica de reintentos y circuito comprobable sin red ni esperas reales.

**Non-Goals:**

- Compartir el estado del circuito entre instancias.
- Descargas en streaming.

## Decisions

### Un cliente por servicio externo

`createHttpClient(service, options)` devuelve un cliente con `fetch(url, init)`. `init` es el de
`fetch` más `safeToRetry`, para las escrituras que se pueden repetir. La configuración y el
circuito quedan asociados a un nombre de servicio.

*Alternativa descartada:* una función suelta `resilientFetch(service, url, init)`, que obliga a
repetir las opciones en cada llamada o a mantener una tabla central.

### En `src/infrastructure`

Junto a `mongo.ts`, porque habla con sistemas externos. `src/lib/identity-keys.ts` pasa a
importar de `infrastructure`.

*Alternativa descartada:* `src/lib`, que ya mezcla utilidades de todo tipo.

### Configuración en el código

Valores por defecto en el cliente (5 s, 2 reintentos, 50 % en 60 s con 5 intentos, 30 s abierto,
tope de `Retry-After` de 10 s), y cada servicio cambia los suyos al crear el cliente. El JWKS usa
2 s y 1 reintento.

*Alternativa descartada:* variables de entorno, que habría que validar y documentar.

### Implementación propia

Sin librería, por decisión del equipo (aprendizaje y poder explicarlo).

*Alternativas descartadas:* `cockatiel` (lo trae todo, pero oculta el funcionamiento) y
`opossum` (sin reintentos).

### El cliente lee el cuerpo dentro de cada intento

Cada intento termina cuando se ha leído el cuerpo entero, y se devuelve una `Response` ya en
memoria. Así el timeout cubre toda la respuesta y un corte a medias se reintenta, cuenta para el
circuito y acaba en 502 o 504.

*Alternativa descartada:* devolver el stream, que deja esos fallos a quien llama.

### Errores como subclases de `AppError`

El cliente lanza errores con estado 502, 504 o 503 (este último con `Retry-After` cuando se
conoce), y `toProblemResponse` no cambia. Las respuestas correctas y los 4xx distintos de 429 se
devuelven tal cual. El motivo real va en `cause` y al log, no en `detail`.

### Espera exponencial con jitter

Alrededor de 0,5 s antes del primer reintento y 1 s antes del segundo, con una parte aleatoria
para que las peticiones no reintenten a la vez. Con `Retry-After` (segundos o fecha) manda la
cabecera.

*Alternativas descartadas:* exponencial sin jitter y espera fija.

### Circuito por ventana deslizante

Por servicio se guardan los resultados de los intentos de los últimos 60 s y el estado (cerrado,
abierto, a prueba), en `globalThis` como las métricas, porque Next.js puede cargar un módulo más
de una vez. Si el circuito se abre a mitad de una llamada, no se hacen más reintentos.

### Pruebas con `fetch` simulado y reloj falso

El mismo estilo que `identity-keys.test.ts`, con la aleatoriedad del jitter fijada.

*Alternativas descartadas:* un servidor HTTP local, solo o combinado.

### Diagramas

En `docs/desarrollo/base.md` se añade un diagrama de estados del circuito y se revisa el de las
claves de Identidad.

### Efecto en otros microservicios

Ningún contrato cambia. Identidad puede recibir un intento más al pedirle las claves; el
intervalo mínimo entre peticiones se mantiene.

## Risks / Trade-offs

- [Cada instancia tiene su circuito y tarda más en abrirse con varias] → aceptable con el
  tráfico del proyecto.
- [Cargar el cuerpo entero en memoria] → vale para JSON y archivos de dependencias; si G3 o G4
  necesitan descargas grandes, se añade entonces una opción de streaming.
- [Los 2 s del JWKS no bastan en un arranque en frío de Identidad] → se sube al verlo en el
  despliegue.
- [El timeout no se prueba con una red real] → se usa `AbortSignal.timeout`, ya presente en
  `fetchJwks`.
