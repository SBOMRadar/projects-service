## ADDED Requirements

### Requirement: RNF-16 Consulta del registro de auditoría

El servicio MUST permitir consultar el registro de auditoría con un listado paginado, ordenado de más reciente a más antiguo, que admita filtros por usuario, acción, tipo de entidad, id de entidad y rango de fechas. La consulta SHALL devolver solo registros de la organización del token, que se obtiene siempre del token y nunca de la petición. Cualquier usuario autenticado de la organización puede consultarla.

#### Scenario: Listado sin filtros

- **WHEN** un usuario autenticado consulta la auditoría sin filtros
- **THEN** la respuesta es 200 con los registros de su organización, del más reciente al más antiguo, junto con el total de registros y el tamaño y el desplazamiento de página aplicados

#### Scenario: Paginación

- **WHEN** un usuario consulta la auditoría indicando tamaño y desplazamiento de página
- **THEN** la respuesta contiene solo la porción pedida, y el total sigue siendo el de todos los registros que cumplen la consulta

#### Scenario: Filtro por usuario

- **WHEN** un usuario consulta la auditoría filtrando por un usuario
- **THEN** solo se devuelven los registros realizados por ese usuario

#### Scenario: Filtro por acción

- **WHEN** un usuario consulta la auditoría filtrando por una acción
- **THEN** solo se devuelven los registros de esa acción

#### Scenario: Filtro por entidad

- **WHEN** un usuario consulta la auditoría filtrando por tipo de entidad y por id de entidad
- **THEN** solo se devuelven los registros de esa entidad

#### Scenario: Rango de fechas inclusivo

- **WHEN** un usuario consulta la auditoría indicando una fecha de inicio y una de fin
- **THEN** se devuelven los registros cuya fecha es igual o posterior a la de inicio e igual o anterior a la de fin, incluidos los que tienen exactamente una de las dos fechas

#### Scenario: Filtros combinados

- **WHEN** un usuario consulta la auditoría con varios filtros a la vez
- **THEN** solo se devuelven los registros que cumplen todos ellos

#### Scenario: Sin resultados

- **WHEN** ningún registro de la organización cumple la consulta
- **THEN** la respuesta es 200 con una lista vacía y total 0

#### Scenario: Solo la organización del token

- **WHEN** existen registros de la organización A y de la B, y un usuario de la A consulta la auditoría
- **THEN** solo se devuelven registros de la A

#### Scenario: Filtrar por algo de otra organización

- **WHEN** un usuario de la organización A filtra por un usuario o una entidad que solo tiene registros en la organización B
- **THEN** la respuesta es 200 con una lista vacía y total 0, indistinguible de la de un filtro sin coincidencias

#### Scenario: Organización indicada en la petición

- **WHEN** la petición incluye una organización distinta de la del token como parámetro de consulta
- **THEN** se ignora y solo se devuelven registros de la organización del token

#### Scenario: Filtro mal formado

- **WHEN** la consulta incluye una fecha que no es válida o un rango cuya fecha de inicio es posterior a la de fin
- **THEN** la respuesta es 400 en formato `problem+json`, con los campos inválidos

#### Scenario: Paginación fuera de límites

- **WHEN** la consulta indica un tamaño de página menor que 1 o mayor que 100, o un desplazamiento negativo
- **THEN** la respuesta es 400 en formato `problem+json`, con los campos inválidos

#### Scenario: Sin token

- **WHEN** se consulta la auditoría sin un token válido
- **THEN** la respuesta es 401
