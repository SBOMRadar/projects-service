# Gobernanza de ramas

Este documento recoge cómo gestionamos las ramas del repositorio: la estrategia que
seguimos, el flujo de trabajo y las reglas concretas. Las reglas cortas para el agente
están en `CLAUDE.md`; aquí está el detalle y la justificación.

## Estrategia: GitHub Flow

Seguimos **GitHub Flow**. Es una estrategia sencilla con una sola rama permanente, `main`,
y ramas cortas que salen de ella y vuelven mediante pull request (PR).

Elegimos GitHub Flow por estas razones:

- **Lo exige el enunciado.** El enunciado de la asignatura (`docs/proyecto/Proyecto-2027.pdf`)
  pide que el código esté en GitHub «siguiendo GitHub Flow».
- **Encaja con un equipo de dos personas.** No necesitamos ramas de integración ni de
  release que coordinar.
- **Encaja con la integración continua.** El CI se ejecuta en cada PR y en cada push a
  `main`, y el enunciado pide compilar, probar y generar la imagen en cada commit.
- **Encaja con nuestro proceso.** Una issue produce una rama, un PR y un merge, igual que
  el ciclo de OpenSpec.

### Alternativas descartadas

- **GitHub Flow con rama `develop`.** Añade un colchón antes de `main`, pero obliga a un
  doble merge y se aleja de lo que pide el enunciado. Con dos personas no aporta lo
  suficiente.
- **Trunk-based development.** Pide commits muy pequeños directos a `main` y ramas de
  horas. No usa un PR por issue, que es la base de nuestro proceso, y tampoco es lo que
  pide el enunciado.

## Flujo de trabajo

1. Toda tarea parte de una issue del tablero.
2. Se crea una rama desde `main` actualizada, con el nombre indicado en la issue.
3. Se trabaja en la rama con un commit por tarea.
4. Se abre un PR hacia `main`. La descripción incluye `Closes #N`.
5. El CI debe pasar y la rama debe estar actualizada con `main`.
6. Se hace merge del PR con un merge commit.
7. La rama se borra automáticamente.

Nunca se hace commit ni push directamente a `main`.

## Nombres de ramas

Formato: `<código-de-la-issue>-<descripción>`, en minúsculas y con guiones. El nombre
exacto es el que aparece en el campo «Rama / change» de la issue.

Ejemplos: `b14-gobernanza-ramas`, `p1-crear-listar-proyectos`.

Todo cambio tiene su issue, también los pequeños (un arreglo tipográfico, un ajuste de
configuración) y los PR técnicos que no pasan por OpenSpec. No hay ramas sin issue.

## Estrategia de merge

Los PR se mergean con **merge commit**.

- Conserva un commit por tarea en el historial de `main`, que es la regla del equipo y
  deja evidencia del trabajo individual de cada persona.
- El PR queda como unidad visible en el historial («Merge pull request #N»).
- El inconveniente es que el historial no es lineal. Lo aceptamos a cambio de conservar
  los commits por tarea.

Descartamos **squash** porque reduce el PR a un solo commit en `main` y se pierden los
commits por tarea, y **rebase** porque reescribe los hashes y es más fácil equivocarse.

## Protección de `main`

La rama `main` está protegida con estas reglas:

| Regla | Valor | Motivo |
| --- | --- | --- |
| PR obligatorio | Sí | Todo entra por PR; no se commitea a `main`. |
| CI en verde | Sí (checks `ci` y `docker`) | `main` debe estar siempre en un estado desplegable. |
| Rama actualizada con `main` antes de mergear | Sí | Evita romper `main` con una integración que no se ha probado. |
| Aprobaciones | No se exigen | Con dos personas, exigirlas nos retrasaría mucho. La revisión se hace igualmente, pero no bloquea el merge. |
| Aplicar a administradores | Sí | Las reglas valen también para nosotros: nadie puede saltárselas. |

## Borrado de ramas

Las ramas se borran tras el merge. El PR conserva todo el historial y los commits, así
que la rama ya no aporta nada. Está activado el borrado automático de ramas al mergear.

## Entornos

GitHub Flow define cómo se integran los cambios, pero no los entornos. Lo acordado es:

- `main` está siempre en un estado desplegable.
- Los entornos no se modelan con ramas: no hay ramas `preprod` ni `prod`.
- **Preprod** se despliega desde `main`: cada merge se publica ahí.
- **Prod** se despliega a partir de releases: al crear una release (con su tag de
  versión) se despliega a producción. Así prod tiene versiones trazables y se puede
  volver a una anterior.

Los detalles del despliegue (workflow, imagen Docker, cuándo se corta una release) se
acuerdan en la issue de despliegue con Docker (B10, #42).
