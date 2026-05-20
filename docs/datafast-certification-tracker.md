# Tracker Datafast

Datafast queda como integracion en pruebas hasta certificacion formal.

## Estado actual

- Checkout de prueba implementado.
- Diagnostico de variables implementado.
- Widget Datafast implementado.
- Status/retorno implementado.
- Errores de autorizacion mapeados a mensaje operativo.

## Pendiente con Datafast

- Confirmar set completo de credenciales del mismo ambiente.
- Confirmar fase 1 vs fase 2.
- Obtener tarjeta de prueba autorizada.
- Ejecutar script de pruebas requerido por Datafast.
- Enviar evidencias a Datafast.
- Recibir aprobacion/certificacion.

## Regla de produccion

No activar Datafast como metodo principal en produccion hasta tener:

- Credenciales productivas.
- MID/TID productivos.
- Certificacion Datafast aprobada.
- Prueba coordinada con monto bajo.

Mientras tanto:

- Stripe puede operar como pasarela principal.
- Pago manual queda como respaldo operativo.
