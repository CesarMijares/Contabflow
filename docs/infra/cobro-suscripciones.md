# Cobro de suscripciones

Este documento cubre la sección 7 de la lista de lanzamiento.

## Cómo funciona hoy

- Los planes se **prepagan por 30 días**. El precio incluye IVA.
- Los medios de pago son **Datafast** (tarjeta) y **transferencia o depósito**, que el administrador valida en el panel.
- **No hay cobro automático.** El cliente renueva cuando quiere desde **Planes** o **Mi suscripción**.
  - Si renueva **el mismo plan antes de que venza**, los 30 días se suman a su fecha de vencimiento actual, así que no pierde días.
  - Si **cambia de plan**, el plan nuevo cuenta desde el día del pago.
- Con el plan vencido, el cliente no puede operar, pero sí puede entrar a **Planes**, **Mi suscripción** y **Soporte**.
- Cada cobro crea el borrador de la factura propia (ver `facturas-suscripcion.md`).

## Avisos de vencimiento

El cron diario (`/api/cron/sri-reintentos`) escribe por correo al dueño de cada empresa:

| Cuándo | Mensaje |
|---|---|
| 7, 3 y 1 días antes | "Tu plan vence en …" con enlace para renovar |
| El día que vence | "Tu plan vence hoy" |
| 3 días después | "Tu plan venció", con enlaces para renovar y descargar los datos |

- Cada aviso sale una sola vez por fecha de vencimiento: queda registrado en `companies/{id}.avisoPlan`.
- Si el envío falla, se reintenta al día siguiente.
- Los avisos dentro de la app (la campana) siguen funcionando como antes.
- El enlace de los correos usa la variable `APP_URL`. Si no está, usa `https://contabflow.vercel.app`.

## Cancelación

En **Mi suscripción**, el dueño puede cancelar o anular la cancelación. Solo el dueño puede hacerlo.

- Al cancelar, **no se corta el acceso**: el servicio sigue hasta la fecha de vencimiento y dejan de llegar los avisos para renovar.
- El día que vence y 3 días después le recordamos que descargue sus datos. Tiene **30 días** para hacerlo, según el Acuerdo de Encargo (punto 11).
- Si vuelve a pagar, la cancelación se anula sola.
- Cada cancelación queda en `billing_cancellations/{companyId}` con el motivo, si lo dio.
- **Eliminar los datos al cumplirse el plazo es, por ahora, un paso manual del administrador.** Revisar `billing_cancellations` cada semana.

## Descarga de datos

En **Mi suscripción → Descargar mis datos**, el dueño o un administrador baja un JSON con todas las colecciones de la empresa, incluidos los XML autorizados por el SRI. Funciona aunque el plan esté vencido.

El archivo no incluye la bitácora de auditoría, los usuarios ni los contadores internos (ver `EXCLUIDAS_DEL_RESPALDO`). Tampoco incluye los archivos subidos, como el logotipo o la firma .p12.

## Pasar Datafast a producción (pasos tuyos)

1. Firmar con Datafast el contrato de comercio electrónico y terminar la certificación en el ambiente de pruebas (fase 2).
2. Recibir de Datafast las credenciales de producción: entity id, token, MID y TID.
3. En Vercel, **solo en Production**, configurar estas variables:

   | Variable | Valor |
   |---|---|
   | `DATAFAST_ENV` | `production` |
   | `DATAFAST_PHASE` | `2` |
   | `DATAFAST_BASE_URL` | `https://eu-prod.oppwa.com` (confirmar con Datafast) |
   | `DATAFAST_ENTITY_ID` | el de producción |
   | `DATAFAST_BEARER_TOKEN` | el de producción |
   | `DATAFAST_MID` | el de producción |
   | `DATAFAST_TID` | el de producción |
   | `NEXT_PUBLIC_DATAFAST_ENV` | `production`. Cambia el botón principal de Planes a Datafast, permite **renovar el plan actual** y quita las etiquetas de "prueba". |

4. Volver a desplegar desde `main`. Las variables `NEXT_PUBLIC_` se fijan durante la compilación.
5. Hacer un pago real con el plan más barato y revisar tres cosas: que el plan se active, que se cree el borrador de factura y que el cobro aparezca en el panel de Datafast. Después reembolsarlo desde Datafast.

En **Preview** se dejan las credenciales de prueba y no se define `NEXT_PUBLIC_DATAFAST_ENV`.

## Stripe

Hasta donde se sabe, Stripe no abre cuentas de comercio en Ecuador. **Recomendación: no usarlo en producción.**

- Con `NEXT_PUBLIC_DATAFAST_ENV=production`, la pantalla de planes ya no lleva a Stripe.
- El código de Stripe (`/api/stripe/*`) sigue en el repositorio. Si no se va a usar, conviene quitarlo, junto con sus variables y su mención en la política de privacidad.

## Lo que falta: cobro automático y reintentos

Cobrar la renovación sin que el cliente intervenga, y reintentar cuando la tarjeta falla, requiere **guardar la tarjeta en Datafast** (tokenización o pagos recurrentes). Eso es un servicio aparte que Datafast tiene que habilitar en el contrato.

Mientras no esté, la renovación es manual y los avisos por correo hacen el trabajo de recordarla. Cuando Datafast lo habilite, se agrega:

- registrar la tarjeta en el primer pago;
- un cobro diario automático a las suscripciones que vencen ese día;
- reintentos a los 1, 3 y 5 días;
- y la opción de desactivar la renovación automática.
