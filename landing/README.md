# ContabFlow Landing

Proyecto publico separado para `contabflow.com`.

## Desarrollo

```powershell
cd landing
npm run dev
```

## Vercel

Crear un proyecto Vercel separado usando este repositorio y configurar:

```text
Root Directory: landing
Production Domain: contabflow.com
```

Variable opcional:

```text
NEXT_PUBLIC_APP_URL=https://app.contabflow.com
```

El SaaS principal queda en el proyecto Vercel actual con dominio futuro `app.contabflow.com`.
