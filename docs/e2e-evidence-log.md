# Bitacora de evidencia E2E

Usa esta bitacora para registrar la ejecucion real de la matriz `docs/e2e-critical-flows-checklist.md`.

## Datos de ejecucion

```text
Fecha:
Ambiente:
URL:
Empresa:
Usuario owner:
Usuario contador:
Usuario compras:
Usuario ventas:
Version/commit:
```

## Evidencia por flujo

| ID | Estado | Documento creado | Asiento | Captura/archivo | Observacion |
| --- | --- | --- | --- | --- | --- |
| E2E-001 | Pendiente |  |  |  |  |
| E2E-002 | Pendiente |  |  |  |  |
| E2E-003 | Pendiente |  |  |  |  |
| E2E-004 | Pendiente |  |  |  |  |
| E2E-005 | Pendiente |  |  |  |  |
| E2E-006 | Pendiente |  |  |  |  |
| E2E-007 | Pendiente |  |  |  |  |
| E2E-008 | Pendiente |  |  |  |  |
| E2E-009 | Pendiente |  |  |  |  |
| E2E-010 | Pendiente |  |  |  |  |
| E2E-011 | Pendiente |  |  |  |  |
| E2E-012 | Pendiente |  |  |  |  |
| E2E-013 | Pendiente |  |  |  |  |
| E2E-014 | Pendiente |  |  |  |  |
| E2E-015 | Pendiente |  |  |  |  |
| E2E-016 | Pendiente |  |  |  |  |
| E2E-017 | Pendiente |  |  |  |  |
| E2E-018 | Pendiente |  |  |  |  |
| E2E-019 | Pendiente |  |  |  |  |
| E2E-020 | Pendiente |  |  |  |  |
| E2E-021 | Pendiente |  |  |  |  |
| E2E-022 | Pendiente |  |  |  |  |

## Evidencia automatizada

Fecha: 2026-05-21
Comando: `npm run test:accounting`
Resultado: 40 pruebas aprobadas, 0 fallidas.

Cobertura agregada para el punto 2:

- Compra con imagen/OCR/asiento/CxP/pago combinado/reverso/anulacion/inventario.
- Venta/factura/asiento/CxC/cobro/reverso/impacto Formulario 104.
- Reportes contables: diario, mayor por cuenta, balance de comprobacion, estado de resultados y balance general sobre movimientos publicados, excluyendo borradores.

Fecha: 2026-05-21
Comando: `npm run test:accounting`
Resultado: 41 pruebas aprobadas, 0 fallidas.

Cobertura agregada para el punto 3:

- Verificacion estatica de clases responsive en modales grandes: compras, facturacion, inventario, Datafast y scanner.
- Verificacion estatica de tablas anchas en produccion con scroll horizontal controlado.
- Confirmacion de alto maximo de viewport, scroll interno y botones apilados en mobile donde aplica.

Pendiente manual:

- Ejecutar los mismos flujos con datos reales desde la UI y adjuntar capturas/documentos en la tabla superior.
- Confirmar que los IDs de documentos creados en Firebase coincidan con los asientos generados y las fichas CxP/CxC.
- Revisar visualmente modales grandes en navegador con viewport laptop y movil antes de cerrar release.

## Cierre

- [ ] Todos los flujos criticos aprobados o documentados como pendiente aceptado.
- [ ] Sin asientos descuadrados.
- [ ] Sin errores de permisos inesperados.
- [ ] Sin documentos de otra empresa visibles.
- [ ] Sin documentos anulados afectando 104.
- [ ] Backup/restore probado con empresa de prueba.
