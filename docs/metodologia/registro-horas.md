# Registro de horas con Hourlog

El enunciado de la asignatura pide, en el documento de entrega, un análisis de los
esfuerzos (en horas) dedicados por cada persona. Para tenerlo, registramos nuestro tiempo
con la extensión de Visual Studio Code **Hourlog**, que guarda cada entrada en un CSV.

Este documento recoge cómo la usamos las dos personas del equipo. Las instrucciones para
el agente están en el bloque de Hourlog de `CLAUDE.md` (lo gestiona la extensión; no lo
edites a mano) y, fuera del bloque, en la regla del cronómetro de la sección «Cómo
trabajamos», que prevalece sobre el bloque en lo de arrancar el timer.

## Por qué Hourlog y no Clockify, Toggl u otras

El enunciado recomienda una herramienta de time tracking como Clockify o Toggl, pero no
obliga a usar ninguna. Elegimos Hourlog por estas razones:

- **Los datos viven en el repositorio.** Cada entrada es una línea de un CSV versionado
  con git, junto al código. No dependemos de una cuenta ni de un servicio externo, y no
  hay que exportar nada para el análisis de esfuerzo: los CSV ya están.
- **Está integrado con el agente.** El agente puede registrar el tiempo de sus sesiones
  (como propuestas que confirma la persona) y consultar las horas desde la línea de
  comandos. Esa integración reduce el toil (el trabajo manual y repetitivo de apuntar las
  horas) y fomenta que el equipo las registre. Las herramientas externas no se integran
  con nuestro flujo con OpenSpec.
- **Las categorías son nuestras.** Las definimos y cambiamos en el repositorio, y son
  compartidas por las dos personas.
- **Se puede adaptar.** Es una extensión que desarrolla uno de los miembros del equipo
  (David), así que podemos ajustarla a lo que necesitemos.

## Instalación

Instala la extensión Hourlog en Visual Studio Code como cualquier otra. Al habilitarla,
el setup se ejecuta solo. Los archivos de Hourlog que hacen falta ya están en el
repositorio (ver «Dónde se guardan los datos»), así que no hay que hacer nada más.

## Qué cuenta como tiempo del proyecto

Todo lo relacionado con el proyecto, no solo el código: reuniones, lectura de la
documentación y de la teoría, revisión de PR y las sesiones de trabajo con el agente.

## Cuándo se registra

Una entrada por issue o tarea:

1. Al empezar a trabajar en una issue, arranca el timer.
2. Al acabar (o al cambiar de issue), páralo y rellena la entrada.

El agente también arranca el timer al empezar a trabajar en cualquier tarea, con issue o
sin ella: comprueba antes con `status` y, si ya hay uno en marcha, no lo reinicia. Así no
dependemos de acordarnos de activarlo a mano.

Así se pueden sumar después las horas por issue. Si dedicas tiempo a algo sin issue
(una reunión, por ejemplo), también se registra, con la referencia vacía.

## Cómo se rellena una entrada

| Campo | Qué poner |
| --- | --- |
| Título y descripción | Qué has hecho, en una o dos frases. |
| Referencia (`--reference`) | El número de la issue, con el formato `#48`. Vacía si no hay issue. |
| Categoría | Una de la tabla siguiente. |

### Categorías

Las categorías indican **en qué tipo de actividad** se fue el tiempo. La capacidad
(`proyectos`, `versiones`...) no es una categoría: ya se sabe por la issue de la
referencia.

| Categoría | Qué entra |
| --- | --- |
| `desarrollo` | Escribir código y sus tests. |
| `openspec` | Proponer, revisar la propuesta y archivar un change. |
| `documentacion` | Escribir o actualizar documentos (`docs/`, documento de entrega, README). |
| `revision` | Revisar los PR del compañero. |
| `reunion` | Reuniones del equipo, con el profesor o con otros equipos. |
| `aprendizaje` | Estudiar teoría, tecnologías o la documentación del proyecto. |
| `infraestructura` | CI, Docker, tooling, configuración del repositorio. |
| `presentacion` | La presentación y el vídeo de demostración. |
| `otros` | Lo que no encaje en ninguna de las anteriores. |

Si una tarea encaja en dos categorías, elige la que más tiempo se haya llevado. Los casos
dudosos se resuelven así, a falta de decidir otra cosa en equipo:

- Escribir una spec o el diseño de un change: `openspec`.
- Escribir un documento de `docs/` que no es de OpenSpec: `documentacion`.
- Configurar el CI o el repositorio: `infraestructura`, aunque se escriba código.

Las categorías son compartidas y las podemos cambiar las dos personas con
`node .hourlog/hourlog.js category add|rename|remove`. Renombrar o borrar una categoría
modifica también los CSV de la otra persona: avisa antes. Usa siempre estos comandos o la
extensión; no edites `.hourlog.json` ni los CSV a mano.

## Dónde se guardan los datos

| Archivo | Qué es | ¿Se sube? |
| --- | --- | --- |
| `hourlog/entries/<persona>.csv` | Las entradas de cada persona. Hay un CSV por persona, así no hay conflictos al hacer merge. | Sí |
| `hourlog/reports/` | Los informes que genera `report`. Cada ejecución crea un archivo nuevo. | Sí |
| `.hourlog.json` | Las categorías compartidas. | Sí |
| `.hourlog/hourlog.js` | La línea de comandos de Hourlog, que usa el agente. | Sí |
| `.hourlog/timer.json` | El timer en marcha. | No (`.gitignore`) |
| `.hourlog.local.json` | Configuración personal. | No (`.gitignore`) |

ESLint y Prettier ignoran `.hourlog/`, `.hourlog.json` y `CLAUDE.md`, porque la extensión
genera esos archivos con su propio formato.

## Entradas del agente

Cuando el agente registra tiempo de una sesión, la entrada queda como `proposed` y **no
cuenta** hasta que se confirma. La confirma la persona de esa sesión, cuando quiera, desde
la extensión o con `node .hourlog/hourlog.js proposals` y `approve`. Nadie confirma las
propuestas de otra persona, ni el agente las suyas.

## Consultar las horas

```
node .hourlog/hourlog.js stats            # tus horas: hoy, semana, mes, total y por categoría
node .hourlog/hourlog.js stats --team     # las de las dos personas
node .hourlog/hourlog.js list --team      # entradas una a una
node .hourlog/hourlog.js report           # informe en Markdown en hourlog/reports/
```

Solo cuentan las entradas confirmadas. El informe de `report` es la base del análisis de
esfuerzo del documento de entrega.
