# Manual operativo de usuario ContabFlow

Este manual resume el uso funcional de ContabFlow para operadores, contadores y administradores.

## 1. Acceso

1. Ingresar con el usuario asignado.
2. Verificar la empresa activa en el encabezado.
3. Confirmar que el plan y la vigencia esten activos.
4. Si la sesion se cierra, revisar Configuracion > Seguridad.

## 2. Empresas

El administrador puede:

- Crear empresas.
- Activar o suspender empresas.
- Seleccionar empresa activa.
- Revisar plan, vigencia y configuracion fiscal.

Regla operativa:

- No mezclar datos de dos empresas. Cada compra, factura, asiento y reporte pertenece a una sola empresa.

## 3. Configuracion fiscal

Antes de facturar o declarar:

- Completar datos del emisor SRI.
- Configurar RUC, razon social, direccion y obligaciones.
- Configurar cuentas contables base.
- Validar periodos contables abiertos.

## 4. Proveedores y clientes

Proveedores:

- Registrar RUC, razon social, contacto y estado.
- Vincular productos ofrecidos.
- Revisar ficha del proveedor para compras, pagos y saldos.

Clientes:

- Registrar identificacion, razon social, direccion y contacto.
- Revisar cuentas por cobrar y facturas relacionadas.

## 5. Inventario

Uso recomendado:

- Crear categorias.
- Crear productos con codigo, nombre, costo, precio de venta, IVA y fotografia.
- Vincular productos con proveedores.
- Actualizar stock desde compras o ajustes controlados.

## 6. Compras

Flujo recomendado:

1. Seleccionar proveedor.
2. Adjuntar factura en imagen o PDF.
3. Usar OCR si el documento esta escaneado.
4. Validar numero de documento, fecha, productos, subtotal, IVA y total.
5. Registrar compra.

Al guardar:

- Se genera asiento contable automatico.
- Se actualiza inventario.
- Si aplica credito, se crea cuenta por pagar.
- La compra alimenta el Formulario 104.

## 7. Cuentas por pagar

El usuario puede:

- Ver saldo pendiente por proveedor.
- Registrar pago parcial.
- Registrar pagos combinados.
- Reversar pagos.
- Abrir compra y asiento relacionados.

Regla:

- No se puede pagar mas que el saldo pendiente.

## 8. Facturacion y POS

Flujo recomendado:

1. Seleccionar cliente.
2. Agregar productos o servicios.
3. Validar cantidad, precio, IVA y descuento.
4. Guardar factura.

Al guardar:

- Se genera asiento automatico.
- Se crea cuenta por cobrar.
- Se actualiza impacto tributario.

## 9. Cuentas por cobrar

El usuario puede:

- Ver saldos pendientes por cliente.
- Registrar cobros parciales o totales.
- Reversar cobros.
- Revisar asiento relacionado.

## 10. Libro diario y reportes

Reportes principales:

- Libro diario.
- Libro mayor.
- Balance de comprobacion.
- Estado de resultados.
- Balance general.

Regla:

- Los reportes deben cuadrar con asientos publicados. Los borradores no deben afectar reportes definitivos.

## 11. Tributario

Modulos disponibles:

- Formulario 104 IVA mensual.
- Formulario 102 renta persona natural obligada.
- ATS.
- Anticipo IR.

Recomendacion:

- Revisar trazabilidad antes de guardar declaraciones.
- Excluir documentos anulados.
- Exportar respaldo cuando aplique.

## 12. Scanner local

Uso:

1. Instalar agente local en Windows.
2. Abrir Configuracion > Scanner Local.
3. Confirmar agente activo.
4. Escanear desde compras o facturacion.

Si falla:

- Abrir `http://127.0.0.1:4567/health`.
- Reinstalar agente si no responde.

## 13. Backup y restore

Antes de restaurar:

- Ejecutar backup.
- Confirmar historial.
- Restaurar solo en empresa objetivo.
- Verificar conteos y auditoria.

## 14. Billing

Metodos:

- Stripe.
- Datafast en pruebas.
- Pago manual por deposito o transferencia.

El cambio de plan debe actualizar:

- Plan.
- Estado de suscripcion.
- Fecha de activacion.
- Fecha de vencimiento.
- Fuente de billing.

## 15. Seguridad

El usuario puede revisar:

- Sesiones activas.
- Dispositivo actual.
- Historial de seguridad.
- Politicas preparatorias de MFA.

Buenas practicas:

- No compartir usuario.
- Cerrar sesiones desconocidas.
- Reportar ubicaciones no reconocidas.
