# Design

## Context

Motivación y alcance: ver `proposal.md`. Requisito: RNF-16 en `specs/base/spec.md`.

Piezas existentes que se reutilizan:

- `withApi` entrega a cada handler un `ctx` con `user` (`userId` y `orgId` salidos del JWT), `correlationId` y `log`.
- `ScopedRepository<T>` (`src/infrastructure/scoped-repository.ts`) acota una colección a una organización: `insert` fija el `orgId` e ignora el que venga en los datos, y `list` lo añade a toda lectura. Los documentos extienden `OrgOwned` (`_id` UUID de texto y `orgId`).
- `metrics` (`src/lib/metrics.ts`) es el registro de Prometheus del servicio.
- `getDb()` (`src/infrastructure/mongo.ts`) da acceso a MongoDB. Si no responde, el driver espera `MONGODB_TIMEOUT_MS` (2 s por defecto) antes de fallar.

`src/services/` existe y está vacío; B7 sería el primer módulo que lo usa.

## Goals / Non-Goals

**Goals:**

- Una sola forma de registrar una acción, con tipos que impidan registrar una acción que no esté en el catálogo.
- Que el registro nunca pueda tumbar la acción auditada.
- Que el aislamiento por organización dependa del mecanismo que ya existe, sin duplicarlo.

**Non-Goals:**

- Función de lectura o endpoint: es B8. En B7 solo se escribe; las pruebas leen con `ScopedRepository.list`.
- Índices: se deciden en B8, cuando se sepa cómo se consulta.
- Registrar desde procesos sin petición (webhooks, outbox): `recordAudit` exige el `ctx` de `withApi`. Cuando haga falta, se añadirá una variante con datos explícitos.

## Decisions

### 1. Un solo módulo: `src/services/audit.ts`

Contiene el catálogo, el tipo del documento y `recordAudit`, con su test al lado (`audit.test.ts`).

- **Alternativa descartada:** repartirlo por capas (`src/domain`, `src/infrastructure`, `src/lib`). Son unas 60 líneas sin lógica de dominio y la colección se accede con `ScopedRepository`, que ya existe. Si B8 lo hace crecer, se divide entonces.

### 2. Firma: `recordAudit(ctx, { action, entityType, entityId, details? })`

`recordAudit` toma `userId`, `orgId` y `correlationId` del `ctx`, nunca de quien llama; así no se pueden falsear ni olvidar. Devuelve `Promise<void>` y **nunca lanza**: el llamador la espera con `await` y no necesita un `try/catch`.

- **Se espera con `await`** (no se lanza sin esperar): así el registro queda escrito antes de responder y, si falla, el error ocurre dentro del flujo controlado de la función en lugar de convertirse en una promesa rechazada sin dueño.
- **Alternativas descartadas** (decididas con el equipo): servicio con datos explícitos (cada llamada repetiría `sub`, `orgId` y correlación y podría equivocarse) y ofrecer ambas capas (más superficie para una issue pequeña).

### 3. Documento `AuditEntry` en la colección `audit_log`

```ts
interface AuditEntry extends OrgOwned {
  userId: string;          // `sub` del token
  action: AuditAction;
  entityType: string;
  entityId: string;
  correlationId: string;
  createdAt: Date;         // la pone el servidor al registrar, no el llamador
  details?: Record<string, unknown>;
}
```

- `_id` y `orgId` los fija `ScopedRepository.insert`: la organización no se puede asignar desde fuera (escenario «Registro acotado a la organización del token»).
- El campo se llama `userId` (como en `AuthUser`) y guarda el `sub` del token.
- `entityType` es un texto no vacío. No se hace catálogo de tipos de entidad: las acciones ya lo son, y un segundo catálogo duplicaría el mantenimiento.
- `details` es opcional y no se rellena en B7.

### 4. Catálogo cerrado y vacío

```ts
export const AUDIT_ACTIONS = [] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];
```

Cada issue que audite algo (G6, P3, V4, V7…) añade sus acciones a este arreglo. La validación es doble: el tipo impide compilar una acción ajena, y en ejecución se comprueba que esté en el catálogo, porque los tipos no protegen ante un valor que llegue por un `as` o desde JavaScript. Si no está, el registro no se guarda (escenario «Acción fuera del conjunto permitido»); se anota en el log y se cuenta en la métrica con la razón `invalid_action`.

- **Alternativa descartada:** catálogo inicial con los ejemplos de la issue. Habría que adivinar nombres que pueden cambiar al implementar cada issue.
- **Consecuencia:** con el catálogo vacío, `AuditAction` es `never` y hoy no se puede llamar a `recordAudit` con tipos correctos. Para poder probarlo, la lógica vive en una fábrica `createAuditRecorder(actions)` y `recordAudit` es `createAuditRecorder(AUDIT_ACTIONS)`. Los tests usan la fábrica con un catálogo de prueba.
- **Alternativa descartada para los tests:** `vi.mock` de `AUDIT_ACTIONS`. Es más frágil y oculta la dependencia.

### 5. Fallo de guardado: se registra y se sigue

Todo el cuerpo de `recordAudit` va dentro de un `try/catch`. Ante un error al guardar:

1. `ctx.log.error` con el error, la acción y la entidad.
2. Se incrementa `audit_record_failures_total{reason="write_error"}`.
3. La función termina sin lanzar.

La métrica se añade a `src/lib/metrics.ts` junto a las existentes, con la etiqueta `reason` (`write_error` o `invalid_action`). Así se pueden crear alertas sobre registros perdidos, que es el riesgo de esta decisión.

- **Alternativa descartada** (decidida con el equipo): que la acción falle si no se puede auditar. Se prefirió disponibilidad.

### 6. Sin índices en B7

La colección se crea sola en el primer `insert`. B8 decidirá los índices cuando se sepa cómo se consulta (por fecha, entidad, usuario…). Solo `_id` está indexado, que es lo que MongoDB crea siempre.

### 7. Documentación

Nueva sección «Auditoría» en `docs/desarrollo/base.md`: cómo registrar una acción, cómo añadir una al catálogo y qué pasa si falla el guardado. Para entender el funcionamiento lleva dos diagramas Mermaid, elegidos con el equipo:

- **Flujo** de `recordAudit`: comprobación de la acción en el catálogo, guardado y la rama de fallo (log y métrica, sin lanzar).
- **Componentes**: cómo se relacionan el handler (`withApi` y su `ctx`), `recordAudit`, `ScopedRepository`, la colección `audit_log` y la métrica.

## Risks / Trade-offs

- [Se pierden registros si Mongo falla y la acción sigue] → La métrica `audit_record_failures_total` permite alertar. Es un límite aceptado al elegir disponibilidad sobre exhaustividad.
- [Si Mongo no responde, `recordAudit` retrasa la acción hasta `MONGODB_TIMEOUT_MS`, 2 s por defecto] → Es el mismo tiempo máximo que espera cualquier otra operación sobre Mongo; el retraso solo se da cuando la base de datos no responde.
- [Con el catálogo vacío, nadie puede usar `recordAudit` hasta que otra issue añada su primera acción] → Es intencionado: B7 deja el componente listo y probado; las issues siguientes lo usan.
- [Sin índices, la colección crecerá sin soporte para consultas] → B8 los crea antes de exponer la consulta. Con el volumen de un proyecto académico no es un problema mientras tanto.
- [`recordAudit` exige el `ctx` de `withApi`] → No sirve fuera de una petición. Se asume porque ninguna issue actual audita desde un proceso en segundo plano; se revisará cuando llegue la primera.
