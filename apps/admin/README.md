# ContabFlow · App interna (Fase 0)

Aplicación Next.js separada para el equipo de iatalenthub. Es el primer paso del plan
«una sola plataforma, dos puertas»: comparte Firebase Auth, Firestore y el mecanismo
TOTP existente con ContabFlow, pero se despliega aparte y no contiene datos de clientes.

> Fase 0 es aditiva: no mueve la app de clientes ni reestructura la raíz del repo.
> El monorepo completo (`apps/web`, `apps/landing`, paquetes compartidos) queda como
> migración incremental posterior.

## Qué incluye

- Login con Firebase Auth (correo/contraseña) en `/login`.
- Sesión de servidor con cookie `httpOnly`, `SameSite=Lax`, 8 horas.
- Acceso solo si se cumplen todas estas condiciones, verificadas en el servidor:
  1. Correo verificado en Firebase Auth.
  2. Dominio permitido (`INTERNAL_ALLOWED_DOMAINS`, por defecto `iatalenthub.com`).
  3. Rol interno activo: `superadmin`, `soporte`, `operaciones` o `lectura`.
  4. Verificación en dos pasos del mecanismo actual de ContabFlow
     (`users/{uid}/private/mfa`, TOTP o código de recuperación, anti-reutilización).
- Matriz de permisos pura y testeable en `src/lib/access.ts`.
- Bitácora append-only en Firestore `internal_audit_logs` para login, logout y accesos
  denegados. No registra tokens, contraseñas ni códigos MFA.
- Home protegida con usuario/rol y módulos futuros marcados por fase.
- API: `POST /api/session`, `DELETE /api/session`, `GET /api/me`, `GET /api/health`.
- Cabeceras de seguridad, CSP y `noindex` en middleware/config/robots.

## Roles

La fuente principal del rol es Firestore `internal_users/{uid}`:

```json
{ "email": "persona@iatalenthub.com", "role": "superadmin", "active": true }
```

Si el documento no existe, se acepta el custom claim `internalRole`. Si el documento
existe con `active: false`, el acceso se deniega aunque exista claim. El rol se
revalida al leer la sesión, así que desactivar a una persona surte efecto sin esperar
a que expire la cookie.

### Alta del primer superadmin

La persona debe existir en Firebase Auth, tener el correo verificado y haber activado
la verificación en dos pasos en ContabFlow. Luego, desde `apps/admin` y con
`FIREBASE_SERVICE_ACCOUNT` presente en el entorno local/seguro (nunca en el repo):

```bash
npm install
npm run grant-role -- persona@iatalenthub.com superadmin
```

El script crea/actualiza `internal_users/{uid}` y el claim `internalRole`. No hay
correos personales hardcodeados.

## Variables de entorno

Solo nombres; los valores se configuran en Vercel/entorno seguro. Ver `.env.example`.

Públicas, con los mismos nombres que la app actual:

- `NEXT_PUBLIC_FIREBASE_API_KEY`
- `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
- `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
- `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `NEXT_PUBLIC_FIREBASE_APP_ID`

Solo servidor:

- `FIREBASE_SERVICE_ACCOUNT`
- `FIRESTORE_DATABASE_ID` (opcional; por defecto `(default)`)
- `FIRMA_ENCRYPTION_KEY` (la misma que usa ContabFlow para descifrar el secreto TOTP)
- `INTERNAL_ALLOWED_DOMAINS` (opcional; por defecto `iatalenthub.com`)

## Correr local

```bash
cd apps/admin
cp .env.example .env.local # completar valores fuera del repo
npm install
npm test
npm run typecheck
npm run dev
```

## Desplegar en Vercel como proyecto separado

1. Crear un proyecto Vercel nuevo desde el mismo repo.
2. Root Directory: `apps/admin`.
3. Framework: Next.js. Build Command e Install Command por defecto.
4. Cargar las variables anteriores en Production (y Preview si se va a probar ahí).
5. Asignar el subdominio interno cuando James lo decida.
6. Verificar `GET /api/health`, login con un usuario interno y que un correo externo,
   sin rol o sin MFA sea denegado y quede en `internal_audit_logs`.

No reutilizar el proyecto Vercel de la app de clientes: el despliegue interno debe poder
avanzar y revertirse sin tocar a los clientes.

## Decisiones pendientes

- Subdominio definitivo (`admin.` u otro menos obvio).
- Quiénes del equipo entran y con qué rol inicial.
- Impersonación futura: siempre solo lectura o con escritura justificada (Fase 3).
- Enrolamiento MFA dentro de la app interna: en Fase 0 se reutiliza el TOTP ya
  enrolado en ContabFlow; quien no lo tenga activo no puede entrar.


## Fase 1: soporte y empresas

- `/soporte`: bandeja con filtros, SLA, detalle con trazabilidad y respuesta al cliente (evento `support_reply` + correo Resend). Permisos `soporte:view` / `soporte:reply`.
- `/empresas`: buscador y ficha 360° (plan, usuarios, tickets, actividad). Permiso `empresas:view`.
- Variables para el correo al cliente: `RESEND_API_KEY` y `EMAIL_FROM` (mismos valores que la app principal); sin ellas la respuesta se guarda y el correo se omite con aviso.

## Fase 2 — Panel general y billing

Panel con MRR estimado (planes pagos activos y vigentes × precio de lista, sin cuentas de
prueba ni cortesías), empresas por plan, pruebas por vencer (7 días), cobros vencidos,
tickets/SLA y altas recientes. Módulo `/billing` con filtros y detalle por empresa:
cambiar plan, extender prueba/vigencia, cortesía sin cobro y registrar reembolso, todo
con **motivo obligatorio** validado en servidor, permiso `billing:write` (operaciones y
superadmin; lectura solo ve, soporte no ve billing) y registro en `internal_audit_logs`,
`billing_audit_log` y la auditoría de la empresa (visible en la ficha 360°).

El cambio de plan espeja `applyBillingPlanToUserAndCompanies` de la app principal: se
aplica al dueño y a todas sus empresas, y el mismo plan vigente suma días. El reembolso
queda registrado como `pending_gateway`: sin claves de Stripe/DataFast en este proyecto
no se ejecuta en pasarela ni se finge ejecutado. Variables nuevas: ninguna.


## Módulo Legal (contratos con clientes)

- `/legal`: estado de contrato por empresa y alerta de pagas activas sin contrato aceptado.
- Contrato desde plantilla versionada (`contrato-servicios-v1`) con snapshot y hash SHA-256 en `legal_contracts`; adendas enlazadas.
- Aceptación en línea con enlace personal (token hasheado, 14 días, un solo uso) en `/aceptar/<token>`; registra IP/user-agent reales. Aceptación asistida marcada como registro interno, sin IP del cliente.
- Envío por Resend (`RESEND_API_KEY`/`EMAIL_FROM`); enlace base con `ADMIN_APP_URL` (por defecto https://admin.iatalenthub.com).
- Firma electrónica: segunda vuelta, no incluida en v1.

## Fase 3 — Operación SRI e impersonación solo lectura

- `/sri`: empresas con comprobantes rechazados/pendientes/error (colecciones reales
  `companies/{id}/{facturas,notasCredito,notasDebito,retenciones,guiasRemision,
  liquidacionesCompra}`, campo `estadoSRI`), certificados por vencer/vencidos/sin
  verificar/sin certificado (`companies/{id}/config/perfil_firma`), errores
  recurrentes (3+), filtros y búsqueda. Detalle por empresa en `/sri/[companyId]`.
- Acciones puntuales con motivo obligatorio ≥8 y bitácora (`internal_audit_logs` +
  auditoría de la empresa), permiso `sri:retry` (operaciones y superadmin; soporte y
  lectura solo `sri:view`):
  - **Reintentar envío** (solo estados transitorios): adelanta `nextAttemptAt` en
    `sri_retry_queue` para que el cron de la app principal reenvíe el mismo XML
    firmado. No se firma ni se envía desde la app interna.
  - **Solicitar revisión** (rechazados/errores): registra la solicitud en
    `internal_sri_requests`, avisa a la empresa y deja bitácora. No modifica el
    comprobante ni simula una corrección.
- **Impersonación solo lectura** (decisión 2026-12-16): desde la ficha de empresa,
  «Ver como soporte» con motivo obligatorio abre una vista de solo lectura dentro de
  la app interna por 30 minutos, con franja visible y bitácora de inicio/fin
  (`internal_impersonation_sessions`). Nunca crea sesión del cliente en la app
  principal ni permite escritura libre; las correcciones van como acciones
  puntuales con motivo. Permiso `impersonacion:use` (superadmin, operaciones y
  soporte; lectura no).
- Lecturas acotadas: 300 empresas, 500 comprobantes por tipo (collectionGroup),
  200 por tipo en el detalle. Variables nuevas: ninguna.
