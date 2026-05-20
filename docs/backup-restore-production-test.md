# Prueba controlada de backup y restore

Objetivo: validar que la empresa puede exportar y restaurar datos sin perdida ni mezcla multiempresa.

## Preparacion

- [ ] Crear empresa de prueba.
- [ ] Crear usuario owner de prueba.
- [ ] Crear plan de cuentas basico.
- [ ] Crear cliente, proveedor, producto.
- [ ] Crear compra, factura, pago y cobro.
- [ ] Generar reportes tributarios.

## Backup

- [ ] Ejecutar backup desde Configuracion.
- [ ] Validar descarga o almacenamiento del archivo.
- [ ] Revisar historial visible.
- [ ] Confirmar usuario, fecha y cantidad de documentos.

## Restore

- [ ] Restaurar en empresa de prueba.
- [ ] Confirmar que no afecta otra empresa.
- [ ] Confirmar conteos por coleccion.
- [ ] Confirmar asientos y reportes.
- [ ] Confirmar auditoria de restore.

## Resultado esperado

- Documentos restaurados con empresa correcta.
- Auditoria registrada.
- Sin escritura directa desde cliente.
- Sin documentos duplicados no esperados.
