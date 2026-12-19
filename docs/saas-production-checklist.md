# Preparacion de produccion SaaS ContabFlow

Este checklist prepara el proyecto principal de ContabFlow para operar como SaaS en Vercel.

## Objetivo de dominios

```text
https://contabflow.com              Landing publica
https://contabflow-landing.vercel.app Dominio temporal de landing
https://app.contabflow.com          SaaS ContabFlow
```

Pendiente:

- Comprar o definir `contabflow.com`.
- Crear `app.contabflow.com`.
- Conectar dominios en Vercel.

## Proyecto Vercel del SaaS

Proyecto recomendado:

```text
Project Name: contabflow-app
Framework Preset: Next.js
Root Directory: ./
Build Command: npm run build
Output Directory: .next
Install Command: npm install
Production Domain: app.contabflow.com
```

## Variables de entorno del SaaS

Usar como base:

```text
.env.production.example
```

Bloques obligatorios:

- Firebase client SDK.
- Firebase Admin SDK.
- Vercel Blob.
- Stripe.
- Datafast.
- OCR.
- Admin panel.

### Variables publicas

```text
NEXT_PUBLIC_APP_URL=https://app.contabflow.com
NEXT_PUBLIC_SUPPORT_EMAIL=soporte@contabflow.com
NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=
NEXT_PUBLIC_FIREBASE_PROJECT_ID=
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
NEXT_PUBLIC_FIREBASE_APP_ID=
```

### Variables privadas

```text
FIREBASE_SERVICE_ACCOUNT=
ADMIN_PANEL_EMAILS=
BLOB_READ_WRITE_TOKEN=
GOOGLE_GENAI_API_KEY=
GEMINI_API_KEY=
```

### Stripe

```text
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
STRIPE_PRICE_BASIC_MONTHLY=
STRIPE_PRICE_PRO_MONTHLY=
```

Crear en Stripe los productos/precios reales y copiar los `price_...` en Vercel.

Webhook de Stripe:

```text
https://app.contabflow.com/api/stripe/webhook
```

Eventos minimos:

- `checkout.session.completed`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.payment_succeeded`

### Datafast

Pruebas:

```text
DATAFAST_ENV=test
DATAFAST_PHASE=1
DATAFAST_BASE_URL=https://eu-test.oppwa.com
```

Produccion futura:

```text
DATAFAST_ENV=production
DATAFAST_PHASE=2
DATAFAST_BASE_URL=https://eu-prod.oppwa.com
```

Variables:

```text
DATAFAST_ENTITY_ID=
DATAFAST_BEARER_TOKEN=
DATAFAST_AUTHORIZATION=
DATAFAST_AUTH_FORMAT=compact
DATAFAST_CURRENCY=USD
DATAFAST_MID=
DATAFAST_TID=
DATAFAST_ECI=0103910
DATAFAST_PSERV=17913101
DATAFAST_RISK_USER_DATA2=ContabFlow
```

Retorno Datafast:

```text
https://app.contabflow.com/payment-success
```

## Firebase Auth

En Firebase Console:

1. Entrar en `Authentication`.
2. Ir a `Settings`.
3. Abrir `Authorized domains`.
4. Agregar:

```text
app.contabflow.com
contabflow-app.vercel.app
localhost
127.0.0.1
```

Cuando la landing tenga dominio:

```text
contabflow.com
www.contabflow.com
```

Solo si la landing usara Firebase Auth directamente. Por ahora la landing no usa Firebase Auth.

## Scanner local y CORS

El scanner local debe seguir escuchando en:

```text
http://127.0.0.1:4567
```

Esto no cambia en produccion porque el scanner esta en la PC del cliente.

Cuando exista el dominio real del SaaS, regenerar instalador:

```powershell
cd tools\contabflow-scanner-agent
.\package-client-installer.ps1 -AllowedOrigins "https://app.contabflow.com"
```

Para etapa temporal con Vercel:

```powershell
.\package-client-installer.ps1 -AllowedOrigins "https://TU-PROYECTO-SAAS.vercel.app,http://localhost:3000,http://127.0.0.1:3000"
```

Validar desde:

```text
https://app.contabflow.com/scanner-diagnostico
```

Debe mostrar:

- agente activo
- scanner detectado
- CORS valido

## URLs hardcodeadas revisadas

### Correctas por diseno

- `http://127.0.0.1:4567`: agente local de scanner.
- `http://localhost:3000`: desarrollo local.
- `https://eu-test.oppwa.com`: default de pruebas Datafast si no existe env.

### Deben quedar como variables

- Landing: `NEXT_PUBLIC_SITE_URL`.
- Landing -> SaaS: `NEXT_PUBLIC_APP_URL`.
- SaaS app URL: `NEXT_PUBLIC_APP_URL`.
- Stripe price IDs: `STRIPE_PRICE_BASIC_MONTHLY`, `STRIPE_PRICE_PRO_MONTHLY`.
- Datafast endpoint y credenciales: `DATAFAST_*`.

## Billing y pagos

### Stripe

- Crea checkout desde `/api/stripe/create-checkout-session`.
- Actualiza plan y vigencia desde `/api/stripe/webhook`.
- Fuente de billing: `stripe`.

### Datafast

- Crea checkout desde `/api/billing/datafast/checkout`.
- Valida retorno desde `/api/billing/datafast/status`.
- Fuente de billing: `datafast`.

### Pago manual

- Cliente reporta desde `/pricing/manual-payment`.
- Admin aprueba desde Billing de la app interna (admin.iatalenthub.com/billing).
- Actualiza plan, `subscriptionStatus`, `planActivatedAt`, `planExpiresAt` y `billingSource`.
- Fuente de billing: `manual`.

## Checklist antes de produccion

- [ ] Dominio `app.contabflow.com` configurado en Vercel.
- [ ] `NEXT_PUBLIC_APP_URL` configurado en Vercel.
- [ ] Firebase Auth authorized domains actualizado.
- [ ] Firestore rules desplegadas.
- [ ] Vercel Blob conectado al proyecto SaaS.
- [ ] `FIREBASE_SERVICE_ACCOUNT` configurado.
- [ ] Stripe webhook apuntando a produccion.
- [ ] Datafast certificado o pendiente marcado como prueba.
- [ ] Instalador scanner generado con dominio real.
- [ ] `/scanner-diagnostico` validado desde dominio real.
- [ ] `/api/health` validado en SaaS y landing.
- [ ] Headers de seguridad verificados en respuesta HTTP.
- [ ] CSP report-only revisada sin violaciones criticas.
- [ ] Borrador de Vercel Firewall revisado en `docs/vercel-firewall/contabflow-draft-rules.json`.
- [ ] Checklist de observabilidad revisado en `docs/production-security-observability.md`.
- [ ] Checklist E2E revisado en `docs/e2e-critical-flows-checklist.md`.
- [ ] Matriz E2E ejecutada con evidencia para flujos criticos.
- [ ] Bitacora E2E documentada en `docs/e2e-evidence-log.md`.
- [ ] Prueba backup/restore ejecutada con `docs/backup-restore-production-test.md`.
- [ ] Checklist performance/SEO revisado en `docs/performance-seo-release-checklist.md`.
- [ ] Playbook de soporte revisado en `docs/support-operations-playbook.md`.
- [ ] Login, dashboard, compras, facturacion, billing y reportes probados en produccion.
