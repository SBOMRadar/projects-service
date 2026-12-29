# Documentación

Documentos de referencia para el equipo y para los agentes. Consúltalos antes de
decidir alcance, requisitos o arquitectura; no los edites a mano salvo que sea una
nueva versión del documento.

## `proyecto/`: documentación del microservicio

| Documento | Qué contiene | Cuándo consultarlo |
| --- | --- | --- |
| [Analisis_funcional_Microservicio_2.pdf](proyecto/Analisis_funcional_Microservicio_2.pdf) | Análisis funcional de «Proyectos e ingesta» (v1.0, 09/12/2026): requisitos funcionales y no funcionales, dependencias, servicios externos, aportaciones al pricing y riesgos. | Fuente de los RF y RNF que cita cada issue y cada change. Consúltalo siempre al proponer o implementar. |
| [02-proyectos-e-ingesta.md](proyecto/02-proyectos-e-ingesta.md) | Notas de partida del microservicio: responsabilidad, eventos que publica y consume, saga de cierre, pricing. Anterior al análisis funcional; lo no marcado como decidido no es definitivo. | Para entender el contexto y las relaciones con otros microservicios. Si contradice al análisis funcional, manda el análisis. |
| [acuerdos-comunes-sbom-radar.pdf](proyecto/acuerdos-comunes-sbom-radar.pdf) | Acuerdos comunes entre los microservicios: JWT, roles, errores, llamadas REST y eventos. Todavía admiten cambios. | Antes de acordar o implementar algo que afecte a otro microservicio. |
| [SBOM_Radar_propuesta.pdf](proyecto/SBOM_Radar_propuesta.pdf) | Propuesta general de SBOM Radar (noviembre de 2026): idea, a quién va dirigido y por qué ahora (Cyber Resilience Act). | Para el contexto de negocio de toda la aplicación. |
| [Proyecto-2027.pdf](proyecto/Proyecto-2027.pdf) | Enunciado de la asignatura: características del microservicio y de la aplicación, en nivel básico y avanzado. | Para saber qué se evalúa y qué características avanzadas se pueden implementar. |

## `teoria/`: teoría de la asignatura

Diapositivas de _Fundamentos de Ingeniería del Software para Sistemas Cloud_.

| Documento | Tema |
| --- | --- |
| [L01 - Cloud Native Applications.pdf](teoria/L01%20-%20Cloud%20Native%20Applications.pdf) | Aplicaciones cloud native |
| [L02 - Microservicios.pdf](teoria/L02%20-%20Microservicios.pdf) | Arquitectura de microservicios |
| [L03 - APIs.pdf](teoria/L03%20-%20APIs.pdf) | Diseño y documentación de APIs |
| [L04 - Frontend.pdf](teoria/L04%20-%20Frontend.pdf) | Frontend |
| [L04 - Pricing-Driven Self-Adaptive CNA.pdf](teoria/L04%20-%20Pricing-Driven%20Self-Adaptive%20CNA.pdf) | Aplicaciones cloud native autoadaptables según el pricing |
| [L07 - Deployment.pdf](teoria/L07%20-%20Deployment.pdf) | Despliegue |
| [L08 - Persistencia.pdf](teoria/L08%20-%20Persistencia.pdf) | Persistencia |

## `desarrollo/`: guías para desarrollar

Documentos vivos del equipo sobre cómo trabajar con lo que ya está construido. A diferencia
del resto de `docs/`, se actualizan con cada change. Un documento por capacidad de OpenSpec.

| Documento | Qué contiene | Cuándo consultarlo |
| --- | --- | --- |
| [base.md](desarrollo/base.md) | Base de la API: crear rutas con `routeHandlers`, autenticación con el JWT, errores `problem+json`, métricas, documentación OpenAPI, aislamiento por organización, MongoDB y salud, y logs. | Antes de crear o modificar cualquier endpoint. |

## `metodologia/`: cómo trabajamos

Acuerdos del equipo sobre el proceso, no sobre el código.

| Documento | Qué contiene | Cuándo consultarlo |
| --- | --- | --- |
| [ramas.md](metodologia/ramas.md) | Gobernanza de ramas: estrategia (GitHub Flow) y su justificación, flujo de trabajo, nombres de ramas, estrategia de merge, protección de `main`, borrado de ramas y entornos. | Antes de crear una rama, abrir un PR o mergear. |
| [registro-horas.md](metodologia/registro-horas.md) | Cómo registramos las horas con Hourlog: qué cuenta, cuándo se registra, categorías, archivos que se suben y cómo consultar las horas. | Antes de empezar a trabajar en una issue y al registrar una entrada. |

## `contratos/`: acuerdos con otros microservicios

Qué compartimos con cada microservicio y qué esperamos de él. Un documento por microservicio.

| Documento | Qué contiene | Cuándo consultarlo |
| --- | --- | --- |
| [vulnerabilidades.md](contratos/vulnerabilidades.md) | Contrato con Vulnerabilidades (propuesta pendiente de acordar): autenticación, consultas del SBOM y de componentes, y eventos. | Antes de implementar un evento o una consulta que use Vulnerabilidades. |
| [identidad.md](contratos/identidad.md) | Contrato con Identidad (pendiente de cerrar): claims del JWT, permisos de cada rol, llamadas entre servicios y preguntas abiertas. | Antes de tocar la autenticación o de crear un endpoint con permisos. |
| [cumplimiento.md](contratos/cumplimiento.md) | Contrato con Cumplimiento (pendiente de acordar): cómo sabemos qué versiones tienen expedientes abiertos. | Antes de implementar un borrado de proyectos, fuentes o versiones. |

## Añadir un documento

1. Colócalo en la carpeta que le corresponde. Si no encaja en ninguna, se decide en
   equipo si crear otra.
2. Añade su fila a este índice.
