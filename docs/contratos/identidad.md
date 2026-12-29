# Contrato con Identidad

Contrato entre «Proyectos e ingesta» e «Identidad» sobre el JWT y los roles (issue #44).
Parte de los [acuerdos comunes](../proyecto/acuerdos-comunes-sbom-radar.pdf).

**Estado: pendiente de cerrar. Los acuerdos comunes todavía admiten cambios.**

El código ya valida el token de usuario según este contrato (ver
[base.md](../desarrollo/base.md)); los permisos por rol todavía no se aplican. Los errores (#41)
y los eventos (#4) se tratan aparte.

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

### Cambios respecto al contrato provisional

| Antes | Con el contrato |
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
- El token de servicio se pide a Identidad con `POST /api/v1/auth/token`, con nuestro
  `client_id` y nuestro secreto, y se reutiliza hasta que esté a punto de caducar.

### Token de servicio

| Claim | Contenido |
| --- | --- |
| `iss` | Emisor, Identidad |
| `sub` | `client_id` del servicio que llama |
| `aud` | Servicio al que se llama (`identity-service`, `documentation-service`…), no `sbom-radar` |
| `scope` | Permisos concedidos |
| `token_use` | Uso del token |
| `exp` | Caducidad (5 minutos) |

No lleva `org`.

Los tokens de servicio se implementarán con las primeras rutas internas (#31 y #32).

## Configuración y claves

| Dato | En local | En la nube |
| --- | --- | --- |
| `iss` | `http://localhost:8080` | URL del gateway, todavía sin decidir |
| JWKS | `http://localhost:8081/.well-known/jwks.json` | La misma ruta con la URL de Identidad |

- `iss` y la URL del JWKS van en variables de entorno.
- Los tokens llevan `kid`. Las claves rotan cada 90 días: se guardan en caché y, si llega
  un `kid` desconocido, se vuelven a pedir.

## Credenciales

- Identidad nos asigna el `client_id`, que es el nombre del servicio (por ejemplo,
  `projects-service`), y nos pasa el secreto por privado. El secreto va solo en `.env`.
- Los `scope` nos los dan cuando les digamos a qué necesitamos llamar.

## Pendiente

- [ ] Pedir los `scope` a Identidad: comprobar el plan (#26) y consultar los expedientes
      en [Cumplimiento](cumplimiento.md) (#12).
- [ ] Confirmar nuestro `client_id` exacto y que sea el `aud` de quienes nos llamen.
- [ ] Cerrar los acuerdos comunes.
- [ ] Adaptar el código y la spec `base` con un change de OpenSpec.
- [ ] Corregir el contrato con Vulnerabilidades (#56): rutas `/internal/v1` y la
      organización en la ruta, en lugar de la cabecera `X-Org-Id`.
- [ ] Preguntar, al abordar el plan (#26), qué contienen `plan_holder` y `pricing_token` y
      cómo se registra el consumo.
