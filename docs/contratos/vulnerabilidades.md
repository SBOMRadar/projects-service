# Contrato con Vulnerabilidades

Contrato entre «Proyectos e ingesta» y «Vulnerabilidades» (issue #56).

**Estado: propuesta nuestra, pendiente de acordar con el equipo de Vulnerabilidades.**

Las rutas y los campos descritos aquí aún no están implementados. Parte de los
[acuerdos comunes](../proyecto/acuerdos-comunes-sbom-radar.pdf), que todavía admiten cambios,
y del [contrato con Identidad](identidad.md). El formato común de los eventos (incluido el
identificador de correlación, #4) y el catálogo de errores (#41) se concretan aparte.

## Resumen

| Qué | Tipo | Requisito | Issue |
| --- | --- | --- | --- |
| SBOM de una versión | Consulta | RF-31 | #31 |
| Comprobar un componente | Consulta | RF-32 | #32 |
| `version.created` | Evento | RF-29 | #30 |
| `working_state.updated` | Evento | RF-30 | #34 |
| `version.support_changed` | Evento | RF-25 | #14 |
| `version.deleted` | Evento | RF-28 | #16 |
| `project.deleted` | Evento | RF-04 | #24 |

## SBOM

- Un documento **CycloneDX 1.6** en JSON **por versión**. No se combinan las versiones de un
  proyecto.
- Lo que se suba en otra versión de CycloneDX o en SPDX se convierte a 1.6.
- Los eventos no llevan el SBOM, sino el enlace a nuestra API para descargarlo.
- Vulnerabilidades consultará OSV, CISA KEV y EPSS a partir del `purl` con versión de cada
  componente: OSV por `purl`, y KEV y EPSS por los CVE que devuelva OSV.

### Ejemplo

Respuesta ilustrativa de la consulta del SBOM de una versión para una aplicación npm,
reducida a tres componentes. Los campos que acompañan a cada componente dependerán de la
herramienta que elijamos para generar el SBOM (S1, #7). Para comprobar componentes hace
falta el `purl`, así que un componente sin él no se puede localizar con esa consulta.

```json
{
  "bomFormat": "CycloneDX",
  "specVersion": "1.6",
  "serialNumber": "urn:uuid:3e671687-395b-41f5-a30f-a58921a69b79",
  "version": 1,
  "metadata": {
    "timestamp": "2026-12-28T16:00:00Z",
    "component": {
      "type": "application",
      "bom-ref": "pkg:npm/portal-web@2.3.0",
      "name": "portal-web",
      "version": "2.3.0",
      "purl": "pkg:npm/portal-web@2.3.0"
    }
  },
  "components": [
    {
      "type": "library",
      "bom-ref": "pkg:npm/%40acme/ui-kit@1.4.0",
      "group": "@acme",
      "name": "ui-kit",
      "version": "1.4.0",
      "purl": "pkg:npm/%40acme/ui-kit@1.4.0",
      "licenses": [{ "license": { "id": "MIT" } }]
    },
    {
      "type": "library",
      "bom-ref": "pkg:npm/lodash@4.17.21",
      "name": "lodash",
      "version": "4.17.21",
      "purl": "pkg:npm/lodash@4.17.21",
      "licenses": [{ "license": { "id": "MIT" } }]
    },
    {
      "type": "library",
      "bom-ref": "pkg:npm/lodash@4.17.20",
      "name": "lodash",
      "version": "4.17.20",
      "purl": "pkg:npm/lodash@4.17.20",
      "licenses": [{ "license": { "id": "MIT" } }]
    }
  ],
  "dependencies": [
    {
      "ref": "pkg:npm/portal-web@2.3.0",
      "dependsOn": ["pkg:npm/%40acme/ui-kit@1.4.0", "pkg:npm/lodash@4.17.21"]
    },
    { "ref": "pkg:npm/%40acme/ui-kit@1.4.0", "dependsOn": ["pkg:npm/lodash@4.17.20"] },
    { "ref": "pkg:npm/lodash@4.17.21", "dependsOn": [] },
    { "ref": "pkg:npm/lodash@4.17.20", "dependsOn": [] }
  ]
}
```

## Autenticación

Las consultas son llamadas entre servicios, como fijan los acuerdos comunes:

- Las rutas están en `/internal/v1/**`, solo para servicios: no se publican en el gateway.
- Vulnerabilidades pide a Identidad un **token de servicio** (`client_credentials`, 5
  minutos) con `POST /api/v1/auth/token` y lo manda en `Authorization: Bearer`. No se
  reenvía el JWT del usuario.
- El token debe ir dirigido a nosotros (`aud`, previsiblemente `projects-service`) y llevar
  el `scope` de la consulta.
- El token de servicio no lleva organización: **va en la ruta**. Su valor es el
  `organizationId` que reciben en los eventos.

Los `scope` que proponemos:

| `scope` | Permite |
| --- | --- |
| `projects.sbom.read` | Consultar el SBOM de una versión y el del estado de trabajo. |
| `projects.components.read` | Comprobar un componente. |

## Consultas

Los errores siguen RFC 9457:

| Código | Cuándo |
| --- | --- |
| 401 | Falta el token, no es válido o no va dirigido a nosotros. |
| 403 | El token no tiene el `scope` de la consulta. |
| 404 | El recurso no existe o no es de la organización de la ruta. |
| 503 | No podemos comprobar el token porque Identidad no responde. |

### SBOM de una versión

```http
GET /internal/v1/organizations/{orgId}/versions/{versionId}/sbom
```

Devuelve el documento CycloneDX tal cual. La descarga para usuarios (RF-23) es otra ruta, en
`/api/v1` y con el JWT del usuario.

### SBOM del estado de trabajo

```http
GET /internal/v1/organizations/{orgId}/sources/{sourceId}/working-state/sbom
```

Devuelve el CycloneDX de la rama principal de la fuente. No es una versión y se sobrescribe
con cada actualización.

### Comprobar un componente

```http
GET /internal/v1/organizations/{orgId}/versions/{versionId}/components?purl=pkg:npm/lodash
```

El componente se identifica con su *package URL* **sin versión**. Respondemos con las
versiones presentes y Vulnerabilidades decide cuáles son vulnerables.

```json
{
  "versionId": "…",
  "purl": "pkg:npm/lodash",
  "present": true,
  "versions": ["4.17.20", "4.17.21"]
}
```

Si el componente no está, la respuesta es `200` con `present: false` y `versions: []`.

## Eventos

Se publican en el exchange común `sbom-radar.events` en formato CloudEvents 1.0, como fijan
los acuerdos comunes. Aquí se describen solo los datos de cada evento. Los `sbomUrl` apuntan
a las rutas internas, así que para descargarlos hace falta el token de servicio.

### `version.created`

Hay una versión nueva. También lo consumen Cumplimiento y Documentación. Sustituye al
nombre anterior, `release.created`.

```json
{
  "organizationId": "…",
  "projectId": "…",
  "projectName": "Portal de clientes",
  "sourceId": "…",
  "sourceName": "portal-web",
  "versionId": "…",
  "versionName": "v2.3.0",
  "createdAt": "2026-12-28T16:00:00Z",
  "generatedWithoutLockfile": false,
  "sbomUrl": "https://<servicio>/internal/v1/organizations/{organizationId}/versions/{versionId}/sbom"
}
```

`generatedWithoutLockfile` indica que el SBOM se generó sin archivo de bloqueo, por lo que
las versiones de los componentes pueden no ser exactas. Vale `null` si se subió un SBOM ya
generado y no podemos saberlo.

Se publica **después de guardar el SBOM**: cuando llega el evento, el `sbomUrl` ya funciona. Aun así,
si la descarga responde 503 hay que reintentarla, y un 404 significa que la versión se ha borrado.

### `working_state.updated`

Ha cambiado el estado de trabajo de una fuente. Es código sin publicar: **no debe abrir
expedientes**.

```json
{
  "organizationId": "…",
  "projectId": "…",
  "projectName": "Portal de clientes",
  "sourceId": "…",
  "sourceName": "portal-web",
  "updatedAt": "2026-12-28T16:00:00Z",
  "generatedWithoutLockfile": false,
  "sbomUrl": "https://<servicio>/internal/v1/organizations/{organizationId}/sources/{sourceId}/working-state/sbom"
}
```

El enlace devuelve el estado **más reciente**, no necesariamente el del momento del evento:
si hay dos cambios seguidos, al procesar el primer aviso ya se descarga el segundo.

### `version.support_changed`

Ha cambiado el fin de soporte de una versión. También lo consume Cumplimiento. Se publica al
guardar el cambio, aunque la fecha sea futura: quien lo consume aplica la fecha, y a partir
de ella deja de reescanear la versión y de abrir expedientes.

```json
{
  "organizationId": "…",
  "projectId": "…",
  "sourceId": "…",
  "versionId": "…",
  "endOfSupportDate": "2027-06-30"
}
```

Si la versión se marca como no soportada en el momento, la fecha es la del día. Si recupera
el soporte, vale `null`.

### `version.deleted`

Se ha borrado una versión. Al borrar una fuente se publica uno por cada versión. Se espera
que Vulnerabilidades deje de reescanearla y borre sus datos.

```json
{
  "organizationId": "…",
  "projectId": "…",
  "sourceId": "…",
  "versionId": "…"
}
```

### `project.deleted`

Se ha borrado un proyecto con sus fuentes, versiones y SBOM. Lo consumen todos los
microservicios. Se espera que Vulnerabilidades deje de reescanear sus versiones y borre sus
datos.

```json
{
  "organizationId": "…",
  "projectId": "…"
}
```

## Contador de vulnerabilidades

El frontend pide el contador de cada proyecto directamente a Vulnerabilidades. Nuestro
servicio **no consume** `finding.detected` ni `finding.exploited`.

## Diferencias con el análisis funcional

- `version.deleted` es nuevo: el análisis no prevé avisar del borrado de una versión o de
  una fuente.
- La ruta del SBOM del estado de trabajo es nueva.
- El contador de vulnerabilidades por proyecto, que aparecía en las notas iniciales, queda
  fuera de nuestro servicio.

## Pendiente

- [ ] Acordar esta propuesta con Vulnerabilidades, incluida la consulta que necesita el
      frontend para el contador.
- [ ] Que Identidad dé a Vulnerabilidades los `scope` propuestos, y confirmar nuestro `aud`.
- [ ] Comunicar a Cumplimiento y Documentación el contenido de los eventos que comparten; si
      descargan el SBOM del `sbomUrl`, necesitan `projects.sbom.read`.
- [ ] Al implementar las consultas (#31 y #32), aceptar tokens de servicio y cambiar en la spec
      `base` la regla de que la organización sale siempre del token (RNF-02).
