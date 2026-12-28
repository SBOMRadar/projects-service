# Contrato con Identidad

Contrato entre «Proyectos e ingesta» e «Identidad» sobre el JWT y los roles (issue #44).
Parte de los [acuerdos comunes](../proyecto/acuerdos-comunes-sbom-radar.pdf).

**Estado: pendiente de cerrar. Los acuerdos comunes todavía admiten cambios.**

El código aún no sigue este contrato: hoy valida el contrato provisional descrito en
[base.md](../desarrollo/base.md). Los errores (#41) y los eventos (#4) se tratan aparte.

## Token de usuario

Identidad firma el token con `RS256` y publica las claves en `/.well-known/jwks.json`.
Comprobamos la firma, `iss`, `aud` y `exp`.

| Claim | Contenido | Qué hacemos con él |
| --- | --- | --- |
| `sub` | Id del usuario | Obligatorio |
| `org` | Organización activa | Obligatorio; sin él respondemos 401 |
| `org_role` | Un solo rol | Decide los permisos |
| `iss` | URL pública del gateway | Debe coincidir con la configurada |
| `aud` | `sbom-radar` | Debe coincidir |
| `exp` | Caducidad | Obligatorio |
| `plan_holder`, `pricing_token` | Datos del plan | No se usan todavía (#26) |

### Cambios respecto a lo que hay hoy

| Hoy | Con el contrato |
| --- | --- |
| `org_id` | `org` |
| `roles`, una lista | `org_role`, un solo rol |
| Clave pública en PEM por variable de entorno | JWKS |
| `iss` y `aud` no se comprueban | Se comprueban |

Mientras no conectemos con Identidad, simulamos el JWKS en local y en los tests.

## Roles

Los roles son `OWNER`, `ADMIN`, `COMPLIANCE_OFFICER`, `DEVELOPER` y `VIEWER`. En este
microservicio pueden hacer lo siguiente:

| Acción | `OWNER` | `ADMIN` | `COMPLIANCE_OFFICER` | `DEVELOPER` | `VIEWER` |
| --- | --- | --- | --- | --- | --- |
| Ver proyectos, versiones y SBOM, y descargarlos | Sí | Sí | Sí | Sí | Sí |
| Crear y editar proyectos y fuentes manuales, subir archivos y sincronizar | Sí | Sí | No | Sí | No |
| Conectar GitHub y vincular o desvincular repositorios | Sí | Sí | No | No | No |
| Borrar proyectos, fuentes o versiones | Sí | Sí | No | No | No |
| Marcar el fin de soporte | Sí | Sí | Sí | No | No |
| Consultar la auditoría | Sí | Sí | Sí | No | No |

Hoy cualquier usuario autenticado de la organización puede consultar la auditoría.

## Llamadas entre servicios

- Los acuerdos comunes ponen las rutas para servicios en `/internal/v1/**`, fuera del
  gateway, con un token de servicio (`client_credentials`, 5 minutos) y un `scope`.
- No se reenvía el JWT del usuario.
- En nuestras rutas internas, **la organización va en la ruta**:
  `/internal/v1/organizations/{orgId}/...`.

Los tokens de servicio se implementarán con las primeras rutas internas (#31 y #32).

## Preguntas para Identidad

- [ ] ¿Qué valor exacto tendrá `iss` en desarrollo y en producción?
- [ ] ¿Cuál es la URL completa del JWKS desde otro servicio? ¿Los tokens llevan `kid`?
      ¿Cada cuánto rotan las claves?
- [ ] ¿Qué claims lleva un token de servicio? ¿Su `aud` es también `sbom-radar`?
- [ ] ¿Cómo conseguimos nuestro `client_id`, el secreto y los `scope`?

## Pendiente

- [ ] Cerrar los acuerdos comunes y recibir las respuestas de Identidad.
- [ ] Adaptar el código y la spec `base` con un change de OpenSpec.
- [ ] Corregir el contrato con Vulnerabilidades (#56): rutas `/internal/v1` y la
      organización en la ruta, en lugar de la cabecera `X-Org-Id`.
- [ ] Preguntar, al abordar el plan (#26), qué contienen `plan_holder` y `pricing_token` y
      cómo se registra el consumo.
