# Auditoria de URLs para produccion

Revision realizada para preparar ContabFlow SaaS y landing.

## URLs locales

| URL | Ubicacion | Estado |
| --- | --- | --- |
| `http://127.0.0.1:4567` | Scanner local | Correcta por diseno |
| `http://localhost:3000` | Desarrollo local e instalador scanner | Correcta para desarrollo |

El scanner no debe apuntar a Vercel. El navegador del cliente llama al agente local en su propio equipo.

## URLs de produccion objetivo

| URL | Uso | Estado |
| --- | --- | --- |
| `https://contabflow.com` | Landing | Pendiente de dominio |
| `https://www.contabflow.com` | Landing alias | Pendiente de dominio |
| `https://app.contabflow.com` | SaaS | Pendiente de dominio |
| `https://contabflow-landing.vercel.app` | Landing temporal | Activa |

## Variables que controlan URLs

Landing:

```text
NEXT_PUBLIC_SITE_URL=https://contabflow.com
NEXT_PUBLIC_APP_URL=https://app.contabflow.com
```

SaaS:

```text
NEXT_PUBLIC_APP_URL=https://app.contabflow.com
```

Scanner:

```powershell
.\package-client-installer.ps1 -AllowedOrigins "https://app.contabflow.com"
```

Datafast:

```text
DATAFAST_BASE_URL=https://eu-test.oppwa.com
```

En produccion:

```text
DATAFAST_BASE_URL=https://eu-prod.oppwa.com
```

## Acciones pendientes

- Definir dominio final.
- Configurar variables en Vercel.
- Regenerar instalador de scanner con dominio final.
- Probar redirects de landing.
- Probar SaaS desde dominio final.
