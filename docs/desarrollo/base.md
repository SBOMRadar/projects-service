# Base de la API

Guía para desarrollar sobre la base de la API (capacidad `base`). El comportamiento
exigido está en la spec ([`openspec/specs/base/spec.md`](../../openspec/specs/base/spec.md));
aquí solo se explica cómo usar lo que ya está construido.

## Crear una ruta

Toda ruta de `src/app/api` envuelve su handler con `withApi`. Un test
(`tests/guard/with-api.test.ts`) falla si algún `route.ts` exporta un handler sin él.

```ts
// src/app/api/v1/things/route.ts
import { withApi } from "@/lib/with-api";

export const GET = withApi(async (request, ctx) => {
  ctx.log.info("listing things"); // el log lleva ya el correlationId
  return Response.json({ items: [] });
});
```

Para una ruta dinámica (`things/[id]/route.ts`), los parámetros llegan ya resueltos
en `ctx.params`:

```ts
export const GET = withApi(async (_request, ctx) => {
  const { id } = ctx.params;
  // ...
});
```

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
