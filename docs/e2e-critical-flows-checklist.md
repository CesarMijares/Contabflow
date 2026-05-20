# Checklist E2E de flujos criticos

Este checklist se puede ejecutar con dominio temporal de Vercel o en local. No requiere dominio final.

## Billing

- [ ] Stripe crea checkout para upgrade.
- [ ] Datafast crea checkout o deja error diagnostico claro.
- [ ] Pago manual crea solicitud.
- [ ] Admin aprueba pago manual.
- [ ] Empresa actualiza `plan`, `subscriptionStatus`, `planActivatedAt`, `planExpiresAt`, `billingSource`.
- [ ] Historial de billing registra decision.

## Compras y CxP

- [ ] Crear compra con proveedor real.
- [ ] Adjuntar imagen o PDF.
- [ ] Ejecutar OCR y revisar datos sugeridos.
- [ ] Registrar compra.
- [ ] Confirmar asiento automatico balanceado.
- [ ] Confirmar inventario actualizado.
- [ ] Confirmar cuenta por pagar creada.
- [ ] Registrar pago combinado.
- [ ] Reversar pago.
- [ ] Anular compra.
- [ ] Confirmar asiento inverso e inventario revertido.

## Facturacion y CxC

- [ ] Crear factura con cliente real.
- [ ] Adjuntar documento fuente si aplica.
- [ ] Confirmar asiento automatico.
- [ ] Confirmar cuenta por cobrar creada.
- [ ] Registrar cobro.
- [ ] Reversar cobro.
- [ ] Confirmar efecto en reportes y tributacion.

## Tributario

- [ ] Generar Formulario 104.
- [ ] Validar trazabilidad por compra/factura/nota.
- [ ] Excluir anulados.
- [ ] Generar Formulario 102.
- [ ] Exportar Excel 102.
- [ ] Generar ATS.

## Reportes contables

- [ ] Libro diario coincide con asientos publicados.
- [ ] Libro mayor coincide por cuenta.
- [ ] Balance de comprobacion cuadra.
- [ ] Estado de resultados refleja ingresos/gastos.
- [ ] Balance general mantiene ecuacion contable.

## Scanner local

- [ ] `/scanner-diagnostico` detecta agente.
- [ ] Detecta scanner conectado.
- [ ] Escaneo carga archivo en compras.
- [ ] Escaneo carga archivo en facturacion.
- [ ] Barra de progreso se muestra durante escaneo.

## Backup y restore

- [ ] Exportar backup desde Configuracion.
- [ ] Ver historial de backup.
- [ ] Restaurar backup en empresa de prueba.
- [ ] Confirmar conteo de documentos procesados.
- [ ] Confirmar auditoria interna.
