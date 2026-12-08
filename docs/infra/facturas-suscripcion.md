# Facturas propias por las suscripciones cobradas

Cada vez que se confirma el pago de una suscripción, ContabFlow crea un **borrador de factura** a nombre de la empresa que pagó. El borrador se crea dentro de la empresa emisora de la plataforma (la empresa con la que IATALENTHUB factura). Desde ahí se emite al SRI con el flujo normal de facturación, que firma el comprobante, lo autoriza, lo contabiliza y lo envía por correo.

## Cuándo se crea el borrador

| Cobro | Momento |
|---|---|
| Transferencia o depósito | Cuando el administrador aprueba la solicitud en el panel de facturación |
| Datafast | Cuando Datafast confirma el pago aprobado y se activa el plan |

Stripe no crea facturas porque, según la lista de lanzamiento, Stripe no abre cuentas de comercio en Ecuador.

## Qué lleva la factura

- **Cliente:** razón social, RUC y dirección de la empresa que pagó. El correo es el de la empresa o, si no tiene, el del dueño o el usuario que pagó.
- **Una línea:** "Suscripción ContabFlow plan …, 30 días (del … al …)", con IVA del 15 %.
- **Monto:** el precio de los planes **incluye IVA**. La base y el IVA se calculan para que sumen exactamente lo cobrado.
- **Forma de pago:** contado. El medio es transferencia para transferencias y depósitos, y tarjeta de crédito o de débito para Datafast.

## Configuración (una sola vez)

1. En ContabFlow de **producción**, crea la empresa emisora (IATALENTHUB) con su RUC. Configura la firma electrónica y el ambiente del SRI, y revisa que el plan de cuentas tenga Cuentas por Cobrar, Ventas e IVA en ventas.
2. Copia el id de esa empresa: es el id del documento en `companies`, en la consola de Firebase.
3. En Vercel, crea la variable `PLATFORM_BILLING_COMPANY_ID` con ese id, **solo en Production**, y vuelve a desplegar desde `main`.
4. Opcional para pruebas: en **Preview**, usa el id de una empresa de prueba de la base de staging.

## Control de cobros

Cada cobro queda registrado en la colección `platform_billing_invoices/{origen}_{idPago}`:

| Estado | Significado | Qué hacer |
|---|---|---|
| `creada` | El borrador existe (`invoiceId`, `numero`) | Emitirlo |
| `sin_emisor` | Falta `PLATFORM_BILLING_COMPANY_ID` | Configurarla y facturar a mano los cobros pendientes |
| `datos_incompletos` | A la empresa que pagó le falta RUC, razón social o correo (`faltantes`) | Completar los datos y facturar a mano |
| `error` | Falló la creación (`error`) | Revisar los logs y facturar a mano |

Un problema al facturar **nunca** bloquea la activación del plan: queda anotado aquí.

## Rutina

El SRI exige facturar el cobro en la fecha en que se recibe. **Todos los días con cobros:** entra a la empresa emisora, ve a **Facturación**, abre los borradores con descripción "Suscripción ContabFlow" y elige **Emitir**. Luego revisa `platform_billing_invoices` para encontrar cobros que no estén en estado `creada`.
