# Proyectos e ingesta

> Punto de partida para la pareja. Recoge lo que se ha hablado hasta ahora; nada de esto es definitivo salvo lo que se marca como **decidido**.

## Contexto del proyecto

SBOM Radar vigila las dependencias (SBOM) de los productos de software de una empresa, detecta vulnerabilidades explotadas y gestiona los plazos de notificación del Cyber Resilience Act (Reglamento UE 2024/2847, obligaciones desde el 11 de septiembre de 2026). La aplicación tiene 5 microservicios, un frontend común (portal comunitario, solo frontend) y un API Gateway.

**SBOM** (*Software Bill of Materials*): la "lista de ingredientes" de un software, es decir, qué librerías lleva y en qué versión. Formatos estándar: CycloneDX y SPDX.

## Responsabilidad

Gestiona los proyectos que se monitorizan, sus versiones y el SBOM de cada versión.

## Lo que sabemos

- **Origen del proyecto (decidido):** se puede elegir desde GitHub, GitLab… o subiendo el archivo directamente.
- **GitHub:** su API devuelve directamente el SBOM de un repositorio (*dependency graph*).
- **GitLab:** solo ofrece el SBOM en su plan de pago más caro (Ultimate). Habría que leer los archivos de dependencias del repositorio (`package.json`, `pom.xml`…) y generarlo a partir de ellos.
- **Webhooks:** GitHub/GitLab avisan de cada cambio en el repositorio, lo que genera una nueva versión y permite reescanear automáticamente.
- **Subida de archivo con conversión (decidido):** el archivo subido se convierte a un formato estandarizado (CycloneDX). Se mencionaron herramientas existentes como CycloneDX CLI y cdxgen, y que encaja bien como **función serverless**.
- **Almacenamiento de los SBOM en S3.**
- **Contador de vulnerabilidades por proyecto**, para mostrar en la lista de proyectos algo como "3 vulnerabilidades críticas".
- **Verificación en la saga de cierre:** comprueba que el SBOM de la versión corregida ya no contiene el componente vulnerable.
- **Prioridad:** es el servicio más pesado, así que se habló de empezar por GitHub y dejar GitLab para una segunda fase.

## Relación con otros microservicios

**Eventos que publica**

| Evento | Lo consumen | Para qué |
| --- | --- | --- |
| `release.created` | Vulnerabilidades, Cumplimiento, Documentación | Nueva versión con su SBOM. Debe llevar el enlace al SBOM en S3 |
| `project.deleted` | Todos | Borrado en cascada |

**Eventos que consume**

| Evento | Publicado por | Para qué |
| --- | --- | --- |
| `finding.detected` / `finding.exploited` | Vulnerabilidades | Mantener el contador de vulnerabilidades de cada proyecto |
| `subscription.changed` | Identidad | Ajustarse al plan |
| `organization.deleted` | Identidad | Borrado en cascada |

**Llamadas síncronas**

- **Proyectos → Identidad:** obtener los tokens de GitHub/GitLab para leer repositorios. Se habló de protegerla con circuit breaker y una caché de corta duración.
- **Vulnerabilidades → Proyectos:** verificar el SBOM de una versión dentro de la saga de cierre.

**Diseño acordado:** Documentación y Cumplimiento no le piden los datos del producto en tiempo real. Se guardan una copia local a partir de los eventos.

## Saga en la que participa

**Cierre de una vulnerabilidad**

1. Vulnerabilidades marca la vulnerabilidad como arreglada en una versión.
2. **Proyectos comprueba que el SBOM de esa versión ya no contiene el componente vulnerable.**
3. Cumplimiento cierra el expediente y se genera el informe final.

Si el paso 2 falla porque el componente sigue en el SBOM, se compensa: la vulnerabilidad vuelve a "afecta" y se avisa al responsable.

## Suscripción y pricing

- Antes de subir un SBOM, consulta síncrona a SPACE para comprobar el límite de uso y registrar el consumo. Si se supera, responde `402`.
- **Límites que se mencionaron como orientación (pendientes):**
    - número de productos vigilados,
    - versiones con SBOM al mes,
    - componentes por SBOM.

## Servicios externos

- GitHub y GitLab (repositorios y webhooks).
- Función serverless de conversión a CycloneDX.
- Amazon S3.

## Características avanzadas que se han mencionado

- API externa (GitHub/GitLab) y almacenamiento en S3.
- Microservicio adicional serverless (la conversión).
- Circuit breaker y caché en la llamada a Identidad.
- Throttling de las subidas de SBOM.

## Pendiente de decidir

- Stack tecnológico.
- Recurso REST y endpoints.
- Modelo de datos (proyectos, versiones, componentes).
- Qué formatos de archivo se aceptan en la subida.
- Límites concretos del plan.
