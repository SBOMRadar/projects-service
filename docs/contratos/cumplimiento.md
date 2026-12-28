# Contrato con Cumplimiento

Contrato entre «Proyectos e ingesta» y «Cumplimiento y notificaciones».

**Estado: decidido por nuestra parte, pendiente de acordar con Cumplimiento.**

## Versiones con expedientes abiertos (RF-27, issue #12)

Antes de borrar, **consultamos a Cumplimiento** qué versiones tienen expedientes abiertos,
con una llamada REST y un token de servicio.

**Si Cumplimiento no responde, no se borra:**

- El borrado automático se reintenta más tarde.
- El borrado manual devuelve un error para que el usuario lo intente después.

Descartamos escuchar sus eventos y marcar las versiones: funcionaría con Cumplimiento
caído y sin `scope`, pero el dato podría llegar con retraso y permitir borrar una versión
con un expediente recién abierto.

## Pendiente

- [ ] Que Cumplimiento acepte ofrecer la consulta, y acordar ruta, parámetros y respuesta.
- [ ] Saber el nombre del `scope` y pedírselo a Identidad.
- [ ] Acordar qué pasa al borrar un proyecto con un expediente abierto.
