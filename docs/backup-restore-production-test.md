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
- Si la vista previa detecta muchas actualizaciones sobre documentos existentes, exige una segunda confirmacion:
  `CONFIRMAR {N} ACTUALIZACIONES`.

Colecciones incluidas: la lista vive en `src/lib/company-backup-collections.ts` (`BACKUP_COLLECTIONS`),
junto con las excluidas a propósito y su motivo (`auditoria`, `users`, `counters`). Una prueba
automática falla si aparece una subcolección de empresa sin clasificar.

Este respaldo es por empresa y lo genera el cliente. Los respaldos de toda la plataforma
(PITR, respaldo diario y exportación a Cloud Storage) están en `docs/infra/respaldos-firestore.md`.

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
- [ ] Si `requiresHighConflictConfirmation` es `true`, validar que el restore no se habilite sin la frase adicional.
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
- [ ] Intentar restaurar backup con alto volumen de actualizaciones sin escribir `CONFIRMAR {N} ACTUALIZACIONES`.
- [ ] Intentar consultar historial sin sesion activa.

## Resultado esperado

- Documentos restaurados con empresa correcta.
- Auditoria registrada.
- Sin escritura directa desde cliente.
- Sin documentos duplicados no esperados.
- Historial visible con usuario, fecha, accion y total de documentos.
- Preview bloquea restores inseguros antes de escribir datos.
- Preview marca restores de alto impacto y exige confirmacion adicional antes de escribir datos.

## Archivo real pequeño de prueba

Fixture local:

```text
tests/fixtures/small-company-backup.json
```

Uso recomendado:

1. Crear una empresa de prueba con `companyId = demo-company`.
2. Cargar el archivo desde Configuracion > Backups y restore controlado.
3. Ejecutar `Validar archivo`.
4. Confirmar que la vista previa muestra 6 documentos.
5. Si esos IDs ya existen, la API debe marcar confirmacion adicional por alto volumen de actualizaciones.
6. Escribir `RESTORE` y, si aplica, `CONFIRMAR 5 ACTUALIZACIONES`.

## Registro de evidencia

| Prueba | Fecha | Usuario | Empresa | Resultado | Evidencia |
| --- | --- | --- | --- | --- | --- |
| Backup exportado |  |  |  |  |  |
| Historial visible |  |  |  |  |  |
| Preview restore |  |  |  |  |  |
| Restore aplicado |  |  |  |  |  |
| Restore bloqueado por empresa distinta |  |  |  |  |  |
| Restore bloqueado por IDs duplicados |  |  |  |  |  |
