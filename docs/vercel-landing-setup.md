# Configuracion de landing ContabFlow en Vercel

Esta guia crea un segundo proyecto Vercel para la landing publica, separado del SaaS principal.

## Objetivo

```text
contabflow.com        Landing publica
app.contabflow.com    SaaS ContabFlow
```

Dominio temporal actual de Vercel:

```text
https://contabflow-landing.vercel.app/
```

Por ahora quedan pendientes:

- Definir dominio real `contabflow.com`.
- Configurar `NEXT_PUBLIC_SITE_URL=https://contabflow.com`.
- Configurar `NEXT_PUBLIC_APP_URL=https://app.contabflow.com`.
- Conectar formulario de contacto a correo real cuando exista correo corporativo.

## Crear segundo proyecto en Vercel

1. Entrar en Vercel.
2. Ir a `Add New...`.
3. Seleccionar `Project`.
4. Importar el repositorio de ContabFlow.
5. En `Configure Project`, colocar:

```text
Project Name: contabflow-landing
Framework Preset: Next.js
Root Directory: landing
Build Command: npm run build
Output Directory: .next
Install Command: npm install
```

6. Confirmar que Vercel muestra `Root Directory: landing`.
7. Crear el proyecto.

## Variables de entorno de la landing

Mientras no exista dominio real, se puede desplegar sin variables o con valores temporales.

Cuando exista dominio:

```text
NEXT_PUBLIC_SITE_URL=https://contabflow.com
NEXT_PUBLIC_APP_URL=https://app.contabflow.com
```

`NEXT_PUBLIC_SITE_URL` alimenta metadata, sitemap y robots.

`NEXT_PUBLIC_APP_URL` alimenta los botones hacia login/pricing del SaaS.

## Dominios

Cuando compres o conectes el dominio:

1. En el proyecto `contabflow-landing`, entrar a `Settings > Domains`.
2. Agregar:

```text
contabflow.com
www.contabflow.com
```

3. En el proyecto SaaS actual, agregar:

```text
app.contabflow.com
```

4. Seguir las instrucciones DNS de Vercel.

## Validacion posterior

Probar:

```text
https://contabflow.com
https://contabflow.com/precios
https://contabflow.com/pricing
https://contabflow.com/planes
https://contabflow.com/contacto
https://contabflow.com/privacidad
https://contabflow.com/terminos
https://contabflow.com/sitemap.xml
https://contabflow.com/robots.txt
```

Confirmar:

- `/pricing` redirige a `/precios`.
- `/planes` redirige a `/precios`.
- Los botones `Ingresar` y `Comenzar` apuntan al SaaS.
- El sitemap usa `https://contabflow.com`.
- El SaaS abre en `https://app.contabflow.com`.

## Contacto

El formulario de contacto actual es visual. Falta conectarlo a un proveedor de correo cuando exista correo corporativo.

Recomendacion futura:

- `ventas@contabflow.com`
- `soporte@contabflow.com`
- `facturacion@contabflow.com`

Luego conectar el formulario con Resend, Google Workspace, Microsoft 365 o proveedor equivalente.
