# Checklist E2E de flujos criticos

Este checklist se puede ejecutar con dominio temporal de Vercel o en local. No requiere dominio final.

## Datos base de prueba

Ambiente:

```text
Local: http://localhost:3000
Vercel temporal SaaS: URL de preview o produccion temporal
Landing temporal: https://contabflow-landing.vercel.app
```

Usuarios sugeridos:

```text
Owner: enterprise.demo@contabflow.app
Admin: admin.demo@contabflow.app
Contador: contador.demo@contabflow.app
Auxiliar: auxiliar.demo@contabflow.app
Ventas: ventas.demo@contabflow.app
Compras: compras.demo@contabflow.app
```

Empresa:

```text
ContabFlow Demo Enterprise
Plan: Empresarial
Pais: Ecuador
Moneda: USD
```

Evidencia minima por prueba:

- Captura de pantalla final.
- ID del documento creado.
- ID del asiento contable cuando aplique.
- Resultado esperado marcado como aprobado o fallido.
- Observacion si hubo error.

Bitacora sugerida:

```text
docs/e2e-evidence-log.md
```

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

## Matriz ejecutable

| ID | Flujo | Rol | Ruta inicial | Accion | Resultado esperado | Evidencia |
| --- | --- | --- | --- | --- | --- | --- |
| E2E-001 | Login y sesion | Owner | `/login` | Iniciar sesion | Dashboard carga y registra sesion activa | Captura + sesion visible |
| E2E-002 | Seguridad | Owner | `/settings` | Revisar sesiones activas | Dispositivo actual visible y cierre de otras sesiones disponible | Captura |
| E2E-003 | Empresa | Owner | `/empresas` | Seleccionar empresa demo | Empresa activa queda en encabezado | Captura |
| E2E-004 | Configuracion fiscal | Owner/Contador | `/configuracion-fiscal` | Guardar datos SRI | Datos persisten al recargar | Captura + valores |
| E2E-005 | Proveedor | Compras | `/proveedores` | Crear proveedor | Proveedor aparece en lista y ficha | ID proveedor |
| E2E-006 | Producto | Compras | `/inventario` | Crear producto con foto | Producto aparece con stock y miniatura | ID producto |
| E2E-007 | Compra OCR | Compras | `/compras` | Adjuntar factura y extraer OCR | Datos sugeridos visibles sin romper formulario | Captura |
| E2E-008 | Compra automatica | Compras | `/compras` | Registrar compra a credito | Crea compra, asiento, inventario y CxP | ID compra + asiento |
| E2E-009 | Pago CxP combinado | Contador | `/cuentas-por-pagar` | Registrar pago combinado | Saldo baja y asiento queda balanceado | ID pago + asiento |
| E2E-010 | Reverso CxP | Contador | `/cuentas-por-pagar` | Reversar pago | Saldo vuelve y asiento inverso existe | ID reverso |
| E2E-011 | Anulacion compra | Contador | `/compras/{id}` | Anular compra sin pagos activos | Compra anulada, inventario revertido, asiento inverso | ID reverso |
| E2E-012 | Cliente | Ventas | `/clientes` | Crear cliente | Cliente aparece en lista | ID cliente |
| E2E-013 | Factura | Ventas | `/facturacion` | Registrar factura | Crea factura, asiento y CxC | ID factura + asiento |
| E2E-014 | Cobro CxC | Contador | `/cuentas-por-cobrar` | Registrar cobro | Saldo baja y asiento queda balanceado | ID cobro |
| E2E-015 | Reverso CxC | Contador | `/cuentas-por-cobrar` | Reversar cobro | Saldo vuelve y asiento inverso existe | ID reverso |
| E2E-016 | Form 104 | Contador | `/tributos-sri` | Generar 104 mensual | Incluye compras/ventas validas y excluye anuladas | Captura trazabilidad |
| E2E-017 | Form 102 | Contador | `/tributos-sri` | Generar y exportar 102 | Excel descarga con metadatos y casilleros | Archivo + captura |
| E2E-018 | ATS | Contador | `/tributos-sri` | Generar ATS | Archivo/resumen queda disponible | Captura |
| E2E-019 | Reportes | Contador | `/reports` | Generar reportes contables | Balance de comprobacion cuadra | Captura |
| E2E-020 | Scanner local | Compras/Ventas | `/scanner-diagnostico` | Escanear documento | Scanner detectado y archivo adjunto | Captura |
| E2E-021 | Backup | Owner | `/settings` | Exportar backup | Historial registra usuario y conteo | Captura |
| E2E-022 | Restore | Owner | `/settings` | Restaurar en empresa prueba | Datos restaurados y auditados | Captura + conteos |

## Criterio de cierre

Para pasar a release candidate:

- 0 errores bloqueantes.
- 0 asientos descuadrados.
- 0 documentos multiempresa mezclados.
- 0 escrituras directas desde cliente en modulos criticos.
- 100% de rutas criticas con evidencia.
- Datafast puede quedar como pendiente si Stripe y pago manual quedan operativos.
