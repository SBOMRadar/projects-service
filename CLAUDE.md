# SBOM Radar · Microservicio Proyectos e ingesta

API en Next.js + TypeScript + MongoDB. Proyecto académico de dos personas.
El contexto completo (stack, reglas transversales, capacidades y tablero)
está en openspec/config.yaml: léelo antes de trabajar.

## Cómo trabajamos

- Todo el trabajo parte de un issue del tablero y se hace con OpenSpec:
  /opsx:propose → revisión humana → /opsx:apply → /opsx:archive → PR.
- Seguimos GitHub Flow (detalle y justificación en docs/metodologia/ramas.md).
- Una rama por issue, desde main actualizada, con el nombre indicado en el issue
  ("Rama / change"): `<código-del-issue>-<descripción>`, en minúsculas y con
  guiones. Todo cambio tiene su issue, también los pequeños; no hay ramas sin issue.
- Nunca hagas commit ni push directamente a main: todo entra por PR, y la
  descripción del PR incluye "Closes #N".
- Los PR se mergean con merge commit (nunca squash ni rebase), para conservar un
  commit por tarea. Para mergear, el CI debe estar en verde y la rama actualizada
  con main. No se exigen aprobaciones, y las reglas valen también para administradores.
  Las ramas se borran tras el merge.
- Un commit por tarea, con un mensaje que diga qué tarea cierra.
- Cronómetro de Hourlog: al empezar a trabajar en cualquier tarea, con issue o sin
  ella, ejecuta `node .hourlog/hourlog.js status`. Si no hay timer en marcha,
  arráncalo con `node .hourlog/hourlog.js start`; si ya hay uno, no lo reinicies.
  Esta regla prevalece sobre la línea del bloque de Hourlog que dice que `start`
  solo se ejecuta si la persona lo pide.
- No dejes ninguna referencia a la IA en commits, descripciones de PR ni
  comentarios: sin `Co-Authored-By`, sin «Generated with Claude Code» ni
  atribuciones similares. El único autor es la persona del equipo (David o
  Fernando).

## Documentación de referencia

En docs/ está la documentación del proyecto y de la asignatura (índice en
docs/README.md, con qué contiene cada documento y cuándo consultarlo):

- docs/proyecto/: análisis funcional del microservicio (fuente de los RF y RNF),
  propuesta de SBOM Radar y enunciado de la asignatura.
- docs/teoria/: diapositivas de la asignatura.
- docs/metodologia/: acuerdos del equipo sobre el proceso (gobernanza de ramas; registro
  de horas con Hourlog: categorías, formato de las referencias y archivos que se suben).

Consúltala antes de decidir alcance, requisitos o arquitectura. Si algo
contradice a openspec/config.yaml o a la spec viva, pregunta antes de seguir.

Los diagramas técnicos son bloques Mermaid dentro de docs/desarrollo/<capacidad>.md;
la regla de cuándo crearlos o actualizarlos está en openspec/config.yaml.

## Comandos

- Arrancar en local: `npm run dev`
- Tests: `npm test` (una pasada; `npm run test:watch` para modo vigilancia)
- Lint: `npm run lint` (formato: `npm run format:check`; tipos: `npm run typecheck`)

## No hagas nunca

- Editar a mano openspec/specs/: solo cambia al archivar un change.
- Escribir secretos, tokens o claves en el código o en commits: solo en .env
  (que no se sube al repo).
- Mover issues a In Progress o Done en el tablero.

## Modo aprendizaje

Proyecto académico: las dos personas del equipo queremos aprender tomando
nosotros las decisiones, también fuera de los comandos de OpenSpec.

- No asumas nada, por básico que parezca. Ante cualquier decisión, para y
  pregunta antes de escribir código o generar contenido.
- Si el tema es nuevo para nosotros o hay alternativas claras, presenta 2 o 3
  opciones con sus pros y contras y espera a que elijamos. Si no, haz una
  pregunta abierta y deja que propongamos nosotros.
- Escucha y construye sobre nuestra propuesta. Si ves errores o riesgos, dilo
  con argumentos, pero no la sustituyas por la tuya sin que lo aceptemos.
- Cuando escribas código, explica qué has hecho y por qué (decisiones y
  alternativas descartadas).
- No vuelvas a preguntar lo que ya está decidido en openspec/config.yaml, en
  la spec viva (openspec/specs/) o en el issue.

<!-- hourlog:start -->
## Time tracking (Hourlog)

If the person started the Hourlog timer and asks you to close the session (or you finish the work), close it with:

```
node .hourlog/hourlog.js stop --title "..." --description "..." --category "<category>" [--reference "..."]
```

The minutes, date and times come from the timer: do not provide them. If the command says no timer is running, do not make one up: tell the person. Only in that case, or if they ask you to, record an estimate with:

```
node .hourlog/hourlog.js add --title "..." --description "..." --minutes N --category "<category>" [--reference "..."]
```

Entries are marked as done with an AI agent by default. If the person asks you to log work they did themselves, without an agent (for example something from two days ago, which you also place with `--date YYYY-MM-DD`), add `--manual` to `add` (or `stop`) so it is marked as manual. Use `--manual` only if the person said so; never guess it.

To check or start the timer:

```
node .hourlog/hourlog.js status
node .hourlog/hourlog.js start [--ago N]
```

- `status` only reports. Run `start` only if the person asks you to; `--ago N` starts it N minutes ago. If one is already running, it fails: do not restart it or write `.hourlog/timer.json` by hand.
- Never discard a timer on your own initiative. `node .hourlog/hourlog.js cancel --confirm` throws the running timer away without recording anything, and that time is lost: use it only if the person expressly asks you to. Without `--confirm` it refuses and tells you how much time would be lost.
- Valid categories: desarrollo, documentacion, reunion, revision, presentacion, openspec, aprendizaje, infraestructura, otros.

To read the hours (they only read, they change nothing):

```
node .hourlog/hourlog.js list [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--status proposed|confirmed] [--team] [--json]
node .hourlog/hourlog.js stats [--team] [--json]
node .hourlog/hourlog.js report [--print]
```

- Use these instead of reading or adding up the CSVs yourself: they apply the same rules as VS Code (only confirmed entries count, the week goes from Monday to Sunday).
- By default they show the person's own hours; `--team` adds up everyone. `report` always covers everyone and saves a new file in `hourlog/reports/`; run it only if the person asks for a report.

Categories are shared by the whole team. You can manage them like the person can:

```
node .hourlog/hourlog.js category list
node .hourlog/hourlog.js category add "<name>"
node .hourlog/hourlog.js category rename "<old>" "<new>"
node .hourlog/hourlog.js category remove "<name>" [--move-to "<other>"] --confirm
```

- Use `category add` only if the person asks you to, or if none of the existing categories fits what you did. Use `category rename` only if the person asks you to; it renames the category in every person's entries too.
- `category remove` also changes the CSV of every person (the entries that use it move to `--move-to`), and it cannot be undone. Never run it with `--confirm` on your own initiative: only if the person expressly asked you to remove that category. Without `--confirm` it refuses and tells you what would change.

Proposals (the entries you record are saved as `proposed` and do not count until they are approved):

```
node .hourlog/hourlog.js proposals
node .hourlog/hourlog.js approve --row N --confirm
node .hourlog/hourlog.js reject --row N --confirm
```

- `proposals` lists them with a row number. It changes nothing.
- Never approve or reject a proposal on your own initiative, and never approve your own. Run `approve` or `reject` with `--confirm` only after the person has expressly told you, in this conversation, to approve or reject that proposal. `reject` deletes the entry and cannot be undone. Without `--confirm` they refuse and show you the entry. Use `--all` instead of `--row N` only if the person asked for all of them.
- Do not edit the hours CSVs by hand: always use these commands. If one fails, read the error and fix the data.
- The time is an honest estimate of your part of the session; do not invent long durations.
<!-- hourlog:end -->
