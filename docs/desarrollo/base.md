# Base de la API

Guía para desarrollar sobre la base de la API (capacidad `base`). El comportamiento
exigido está en la spec ([`openspec/specs/base/spec.md`](../../openspec/specs/base/spec.md));
aquí solo se explica cómo usar lo que ya está construido.

## Crear una ruta

Las rutas de `src/app/api` declaran sus handlers con `routeHandlers`, que envuelve cada
uno con `withApi` (correlación, logs y errores `problem+json`) y responde 405 con el
formato común a los métodos que la ruta no implementa. Un test
(`tests/guard/with-api.test.ts`) falla si algún `route.ts` exporta un handler sin
`withApi`.

```ts
// src/app/api/v1/things/route.ts
import { routeHandlers } from "@/lib/route-handlers";

export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = routeHandlers({
  GET: async (request, ctx) => {
    ctx.log.info("listing things"); // el log lleva ya el correlationId
    return Response.json({ items: [] });
  },
  POST: async (request, ctx) => {
    // ...
  },
});
```

Exporta siempre los seis nombres, aunque la ruta no implemente todos los métodos: los
que no implementa responden 405 con `Allow`, y `OPTIONS` anuncia solo los reales. Si
exportases solo `GET`, Next.js respondería a un `POST` con un 405 vacío, sin el formato
común. `HEAD` lo atiende Next.js a partir de `GET`.

Para una ruta dinámica (`things/[id]/route.ts`), los parámetros llegan ya resueltos
en `ctx.params`:

```ts
export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = routeHandlers({
  GET: async (_request, ctx) => {
    const { id } = ctx.params;
    // ...
  },
});
```

Las rutas que no existen bajo `/api/v1` responden 404 con el formato común gracias a la
ruta comodín `src/app/api/v1/[...path]/route.ts`; las rutas reales tienen prioridad
sobre ella.

`ctx` contiene:

| Campo           | Qué es                                                         |
| --------------- | -------------------------------------------------------------- |
| `correlationId` | Identificador de correlación de la petición                    |
| `params`        | Parámetros de la ruta dinámica (vacío si no hay)               |
| `log`           | Logger (`pino`) que añade el `correlationId` a cada línea      |

`withApi` se encarga además de devolver `X-Correlation-Id` en la respuesta.

## Devolver errores

No construyas la respuesta de error a mano: lanza un error de aplicación y `withApi`
lo convierte a `application/problem+json` (RFC 9457) con el identificador de
correlación.

```ts
import { NotFoundError, ValidationError } from "@/lib/errors";

throw new NotFoundError(); // 404
throw new ValidationError([{ field: "name", message: "Required" }]); // 400
throw new MethodNotAllowedError("DELETE", "GET, HEAD, OPTIONS"); // 405 (lo lanza routeHandlers)
```

Cualquier otro error (un `Error` normal, un fallo de MongoDB…) produce un 500 genérico
sin detalles internos, y se registra en el log con su error completo. Los errores
previsibles deben tener su propio error de aplicación para no acabar en un 500.

Las respuestas de error usan `type: "about:blank"`; un catálogo común de tipos entre
microservicios se plantea en la issue B9.

## Logs

Se escriben con `pino` en JSON por la salida estándar. El nivel se controla con la
variable de entorno `LOG_LEVEL` (`info` por defecto; en los tests es `silent`). Dentro
de un handler usa `ctx.log`; fuera de una petición, `logger` de `@/lib/logger`.
