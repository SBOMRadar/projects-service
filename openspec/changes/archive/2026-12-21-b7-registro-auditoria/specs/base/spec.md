## ADDED Requirements

### Requirement: RNF-16 Registro de auditoría

El servicio MUST disponer de un registro de auditoría común, con un único formato, en el que cualquier funcionalidad deje constancia de las acciones importantes. Cada registro SHALL incluir quién (`sub` del token), organización, acción, tipo e id de la entidad, fecha e identificador de correlación, tomados siempre de la petición autenticada. La acción SHALL pertenecer a un conjunto cerrado definido por el servicio.

#### Scenario: Registro completo de una acción

- **WHEN** una funcionalidad registra una acción permitida sobre una entidad durante una petición autenticada
- **THEN** se guarda un registro con el `sub` del usuario, su organización, la acción, el tipo y el id de la entidad, la fecha y el identificador de correlación de esa petición

#### Scenario: Registro sin detalles

- **WHEN** se registra una acción sin indicar detalles
- **THEN** el registro se guarda igualmente, sin ellos

#### Scenario: Registro con detalles

- **WHEN** se registra una acción indicando detalles
- **THEN** el registro guarda esos detalles junto con el resto de campos; el servicio no guarda por sí mismo el valor anterior y posterior del cambio

#### Scenario: Registro acotado a la organización del token

- **WHEN** se registra una acción durante una petición de un usuario de la organización A
- **THEN** el registro pertenece a la organización A y no se puede asignar a otra organización

#### Scenario: Registros de otra organización no accesibles

- **WHEN** se leen registros de auditoría en nombre de un usuario de la organización A
- **THEN** solo se obtienen registros de la organización A

#### Scenario: Acción fuera del conjunto permitido

- **WHEN** se intenta registrar una acción que no pertenece al conjunto de acciones definido por el servicio
- **THEN** el registro no se guarda

#### Scenario: Fallo al guardar el registro

- **WHEN** el guardado de un registro falla (por ejemplo, la base de datos no responde)
- **THEN** la acción auditada continúa con normalidad, y el fallo queda anotado en el log y contado en una métrica
