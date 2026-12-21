# Proposal

Issue de origen: [#39 · B7 · Registro de auditoría](https://github.com/SBOMRadar/projects-service/issues/39).
Requisitos que cubre: RNF-16. Relacionados: RNF-02 (aislamiento por organización) y RNF-14.

## Why

Varias issues posteriores (vincular y desvincular repositorios, borrados, fin de soporte…) tienen que dejar constancia de quién hizo qué y cuándo. Si cada una define su propio formato, los registros serán incompatibles entre sí y B8 (consulta de auditoría) no podrá leerlos de forma uniforme. Conviene fijar ahora un único componente común, antes de que existan esas issues.

## What Changes

- Nuevo componente común de auditoría con una única forma de registrar una acción: una función `recordAudit(ctx, …)` que toma el usuario (`sub`), la organización y el id de correlación del contexto de `withApi`.
- Cada registro guarda: quién (`sub`), organización, acción, tipo de entidad, id de la entidad, fecha e id de correlación. Incluye un campo opcional `details` para poder añadir más adelante información como el valor antes y después del cambio; en esta issue no se rellena.
- Los registros se guardan en una colección de MongoDB, siempre acotados a la organización del token (con el mismo mecanismo de aislamiento que el resto de colecciones).
- Si el guardado de un registro falla, la acción auditada continúa: el fallo se escribe en el log y se cuenta en una métrica.
- Se documenta el componente en `docs/desarrollo/base.md`.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `base`: se añade el requisito de auditoría (RNF-16): formato único del registro, aislamiento por organización y comportamiento ante un fallo de guardado.

## Impact

- Código nuevo en `src/lib` (función de registro) y `src/infrastructure` o `src/domain` (colección y tipo del registro). La ubicación exacta se decide en el diseño.
- Una colección nueva en MongoDB, con sus índices (a decidir en el diseño).
- Documentación: `docs/desarrollo/base.md`.
- No se crean endpoints ni cambia ninguna ruta existente; no hay cambios incompatibles.
- Dependencias: ninguna nueva. Se apoya en B1 y B3, ya cerradas.

## Fuera de alcance

- Consultar el registro por API: es B8 (#40).
- Guardar el valor antes y después del cambio (solo se deja el campo `details`).
- Publicar el registro como evento o por el outbox: B4 aún no existe.
- Plazo de conservación o borrado de registros antiguos.
- Llamar a `recordAudit` desde las acciones concretas (repositorios, borrados, fin de soporte): lo hará cada issue que las implemente.

## Acuerdos pendientes con otros microservicios

Ninguno. La auditoría es interna a este microservicio.
