# Plan de Firewall y rate limiting

Este plan no depende del dominio final. Es la guia para activar reglas cuando el proyecto este en Vercel.

## Regla 1: sesiones

Ruta:

```text
POST /api/security/sessions
```

Objetivo:

- Reducir abuso de login/session bootstrap.
- Evitar loops de sesion por cliente o navegador roto.

Umbral inicial:

```text
20 requests / 60 segundos / IP
```

Accion:

```text
deny 429
```

## Regla 2: OCR y uploads

Rutas:

```text
POST /api/compras/ocr
POST /api/blob/upload
```

Umbral inicial:

```text
12 requests / 60 segundos / IP
```

Motivo:

- OCR consume cuota y latencia.
- Upload consume Blob y ancho de banda.

## Regla 3: billing checkout

Rutas:

```text
POST /api/stripe/create-checkout-session
POST /api/billing/datafast/checkout
```

Umbral inicial:

```text
10 requests / 60 segundos / IP
```

Nota:

- No aplicar esta regla a `/api/stripe/webhook`.
- Stripe webhook se protege por firma, no por sesion de usuario.

## Managed rules

Activacion recomendada:

- Bot Protection: `challenge`
- AI Bots: `deny`
- OWASP: iniciar en `log`; pasar a `deny` despues de revisar falsos positivos.

## Archivo de apoyo

Existe un borrador en:

```text
docs/vercel-firewall/contabflow-draft-rules.json
```

Ese archivo no aplica reglas por si solo. Sirve como mapa para configurar Vercel Firewall desde dashboard o API.
