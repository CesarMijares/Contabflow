# Prueba controlada de backup y restore

Objetivo: validar que la empresa puede exportar y restaurar datos sin perdida ni mezcla multiempresa.

## Alcance tecnico

API segura:

```text
GET  /api/company/backups?companyId={companyId}
POST /api/company/backups
GET  /api/company/backups/history?companyId={companyId}
```

Controles obligatorios:

- Token Firebase en `Authorization: Bearer`.
- Sesion activa validada.
- Rol `owner` o `admin`.
- Backup con `type: contabflow-company-backup`.
- `schemaVersion: 1`.
- Restore solo en la misma `company.id`.
- Confirmacion exacta: `RESTORE`.

Colecciones incluidas:

```text
chart_of_accounts
journal_entries
journal_lines
accounting_templates
accounting_recurring_entries
closed_periods
clientes
proveedores
productos
product_categories
compras
purchase_price_history
payments_payable
payments_receivable
facturas
notasCredito
notasDebito
production_orders
config
sri_forms
notifications
```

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
- [ ] Confirmar que el archivo contiene `summary`.
- [ ] Confirmar que el archivo contiene `generatedAt`.

## Restore

- [ ] Cargar archivo JSON.
- [ ] Ejecutar vista previa.
- [ ] Revisar `createCount`, `updateCount`, `conflictCount` y `blocked`.
- [ ] Restaurar en empresa de prueba.
- [ ] Confirmar que no afecta otra empresa.
- [ ] Confirmar conteos por coleccion.
- [ ] Confirmar asientos y reportes.
- [ ] Confirmar auditoria de restore.

## Pruebas negativas

- [ ] Intentar cargar un JSON no valido.
- [ ] Intentar restaurar sin escribir `RESTORE`.
- [ ] Intentar restaurar backup de otra empresa.
- [ ] Intentar restaurar backup con coleccion no permitida.
- [ ] Intentar restaurar backup con IDs duplicados dentro de una coleccion.
- [ ] Intentar restaurar backup mas viejo que el ultimo restore aplicado.
- [ ] Intentar consultar historial sin sesion activa.

## Resultado esperado

- Documentos restaurados con empresa correcta.
- Auditoria registrada.
- Sin escritura directa desde cliente.
- Sin documentos duplicados no esperados.
- Historial visible con usuario, fecha, accion y total de documentos.
- Preview bloquea restores inseguros antes de escribir datos.

## Registro de evidencia

| Prueba | Fecha | Usuario | Empresa | Resultado | Evidencia |
| --- | --- | --- | --- | --- | --- |
| Backup exportado |  |  |  |  |  |
| Historial visible |  |  |  |  |  |
| Preview restore |  |  |  |  |  |
| Restore aplicado |  |  |  |  |  |
| Restore bloqueado por empresa distinta |  |  |  |  |  |
| Restore bloqueado por IDs duplicados |  |  |  |  |  |
