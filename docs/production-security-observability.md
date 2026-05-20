# Seguridad y observabilidad de produccion

Este documento deja el bloque operativo minimo para publicar ContabFlow con trazabilidad, monitoreo y controles de borde.

## Headers activos

El SaaS y la landing aplican headers globales desde `next.config.ts`:

- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy`
- `Strict-Transport-Security` solo en produccion
- `Content-Security-Policy-Report-Only`

La CSP esta activa en modo report-only. No bloquea todavia; permite observar violaciones antes de pasar a modo estricto porque ContabFlow usa Datafast, Stripe, Google Analytics, Firebase, Vercel Blob y el agente local del scanner.

## Health checks

Endpoints disponibles:

```text
https://app.contabflow.com/api/health
https://contabflow.com/api/health
```

Respuesta esperada:

```json
{
  "ok": true,
  "app": "contabflow-saas",
  "environment": "production",
  "version": "commit",
  "region": "iad1",
  "timestamp": "2026-05-20T00:00:00.000Z"
}
```

Estos endpoints no exponen secretos ni datos de clientes. Sirven para monitoreo simple de uptime y diagnostico de despliegue.

## Observabilidad en Vercel

Checklist por despliegue:

- Revisar `Runtime Logs` despues de cada deploy.
- Confirmar que `/api/health` responde `ok: true`.
- Revisar errores 4xx/5xx por ruta critica.
- Revisar `Function Duration` para OCR, reportes, backup/restore y tributos.
- Activar Web Analytics y Speed Insights si el plan de Vercel lo permite.
- Revisar violaciones CSP report-only despues de usar billing, scanner, OCR y formularios tributarios.

Rutas criticas:

- `/api/stripe/webhook`
- `/api/stripe/create-checkout-session`
- `/api/billing/datafast/checkout`
- `/api/billing/datafast/status`
- `/api/billing/manual-payment-requests`
- `/api/compras/create`
- `/api/compras/ocr`
- `/api/facturacion/create`
- `/api/accounts-payable/pay`
- `/api/accounts-receivable/collect`
- `/api/company/backups`
- `/api/tributos-sri/form104/generate`
- `/api/tributos-sri/form102/generate`

## Rate limiting recomendado

El rate limiting fuerte debe vivir en Vercel Firewall/WAF o una capa central antes de llegar a Firebase Admin SDK.

Prioridad alta:

- Login/session bootstrap: `/api/security/sessions`
- OCR: `/api/compras/ocr`
- Blob upload/delete/file: `/api/blob/*`
- Datafast checkout/status/self-test
- Stripe checkout
- Backup/restore
- Search global

El borrador de reglas esta documentado en:

```text
docs/vercel-firewall/contabflow-draft-rules.json
docs/vercel-firewall-rate-limit-plan.md
```

Reglas sugeridas:

- Limitar por IP + usuario autenticado.
- Limitar OCR y uploads por minuto.
- Limitar billing checkout por usuario y empresa.
- Excluir webhooks firmados de Stripe del rate limit de usuario, pero monitorear por firma invalida.

## Alertas minimas

Crear alertas manuales o externas para:

- 5xx en rutas de billing.
- Fallos repetidos de `/api/security/sessions`.
- Errores de Firebase Admin credential.
- Fallos de Blob upload.
- Fallos de OCR por cuota o credencial.
- Stripe webhook sin firma valida.
- Datafast `user authorization failed`.

## Revision de secretos

Antes de produccion:

- No commitear `.env.local`.
- No commitear `FIREBASE_SERVICE_ACCOUNT`.
- No commitear tokens Datafast ni Stripe.
- Mantener `.env.production.example` sin valores reales.
- Revisar que los logs no impriman tokens completos.
- Usar variables Vercel por ambiente: Preview y Production separados.

## Pendiente de endurecimiento posterior

- Pasar CSP de `Report-Only` a enforcement cuando no existan violaciones reales.
- Vercel Firewall con reglas reales por ruta.
- Monitoreo externo con ping a `/api/health`.
- Alertas por Slack/email cuando exista correo corporativo.
- Dashboard de errores por modulo contable.
