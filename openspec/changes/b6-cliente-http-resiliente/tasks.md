# Tasks

Un commit por tarea, con sus tests y su documentación. Antes de marcar cada una: `npm run lint`,
`npm run typecheck`, `npm run format:check` y `npm test`.

## 1. Cliente HTTP

- [x] 1.1 Crear `createHttpClient` en `src/infrastructure` con timeout por intento, lectura del
      cuerpo dentro del intento y errores 502, 504 y 503; los 4xx distintos de 429 se devuelven
      tal cual. Tests con `fetch` simulado de cada caso, incluido que el error no revela URL,
      credenciales ni cuerpo. Documentar el uso del cliente y sus errores en
      `docs/desarrollo/base.md`.
- [x] 1.2 Añadir los reintentos: `GET`, `HEAD` y `safeToRetry`, ante red, timeout y 5xx, con
      espera exponencial y jitter; 5 s y 2 reintentos por defecto. Tests con reloj falso de los
      escenarios de reintentos. Documentarlo en `base.md`.
- [ ] 1.3 Tratar el 429: `Retry-After` en segundos o fecha, tope de 10 s configurable, y 503 sin
      reintento si lo supera (con `Retry-After`) o si falta la cabecera. Tests de los tres
      escenarios. Documentarlo en `base.md`.
- [ ] 1.4 Añadir el circuito por servicio: ventana de 60 s, más del 50 % con al menos 5
      intentos, 30 s abierto y un intento de prueba, con el estado en `globalThis`. Tests de
      cada escenario del circuito. Añadir a `base.md` su diagrama de estados.

## 2. Visibilidad

- [ ] 2.1 Registrar en el log los intentos fallidos, los reintentos y los cambios de estado,
      con el id de correlación y sin cabeceras de autorización ni parámetros de la URL, y
      publicar en `/api/v1/metrics` las llamadas por resultado, los reintentos y el estado del
      circuito. Tests del contenido del log y de las métricas. Actualizar Logs y Métricas en
      `base.md`.

## 3. Claves de Identidad

- [ ] 3.1 Sustituir `fetchJwks` por el cliente (2 s, 1 reintento), manteniendo el 503 sin la
      clave y el rechazo de redirecciones. Tests de RNF-09, incluido el fallo puntual que se
      resuelve al reintentar. Actualizar el apartado y el diagrama de las claves en `base.md`.
