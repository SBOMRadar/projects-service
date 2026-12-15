# SBOM Radar · Microservicio Proyectos e ingesta

API en Next.js + TypeScript + MongoDB. Proyecto académico de dos personas.
El contexto completo (stack, reglas transversales, capacidades y tablero)
está en openspec/config.yaml: léelo antes de trabajar.

## Cómo trabajamos

- Todo el trabajo parte de un issue del tablero y se hace con OpenSpec:
  /opsx:propose → revisión humana → /opsx:apply → /opsx:archive → PR.
- Una rama por issue, con el nombre indicado en el issue ("Rama / change").
- Nunca hagas commit ni push directamente a main: todo entra por PR, y la
  descripción del PR incluye "Closes #N".
- Un commit por tarea, con un mensaje que diga qué tarea cierra.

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