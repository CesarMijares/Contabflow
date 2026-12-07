# Sentry: registro de errores y monitor de disponibilidad

Cubre los puntos 11 (registro de errores) y 12 (monitor de disponibilidad) de la lista de lanzamiento. Usa el plan gratuito Developer de Sentry: 1 usuario y 5 000 errores al mes.

- Organización: `iatalenthub` (la que muestra la dirección `iatalenthub.sentry.io`)
- Proyecto: `contabflow`

Los dos nombres están en `src/lib/sentry-options.ts`; no son secretos. Las variables `SENTRY_ORG` y `SENTRY_PROJECT` de Vercel, si existen, mandan sobre ellos.

No hace falta correr el asistente `npx @sentry/wizard` que sugiere Sentry: este PR ya hace lo mismo a mano. Correrlo duplicaría archivos.

## Qué se envía y qué no

| Se envía | No se envía |
| --- | --- |
| Tipo y mensaje del error, con RUC, cédulas, claves de acceso, correos, teléfonos y tokens reemplazados por `[ruc]`, `[correo]`, etc. | Cookies, cabeceras, cuerpo de las peticiones, parámetros de la URL |
| La ruta (`/api/facturacion/create`), sin parámetros | Datos del usuario (correo, IP) |
| Pila de llamadas con las líneas del código | Valores de las variables en cada línea |
| Entorno: `production` o `staging` | Grabaciones de pantalla (desactivadas) |

El filtro está en `src/lib/sentry-options.ts` y lo prueban `tests/sentry-options.test.ts`. Los campos cuyo nombre sugiere un dato sensible (`ruc`, `email`, `password`, `p12`, `token`…) se reemplazan por `[filtrado]`.

El navegador no habla con Sentry directamente: envía a `/api/monitoring` en el propio dominio, y el servidor lo reenvía. Por eso no hubo que abrir la política de seguridad de contenido (CSP) y los bloqueadores de anuncios no cortan los errores.

**Privacidad:** Sentry es un servicio que guarda datos fuera del país. Va en la política de privacidad (punto 29), con la región que elegiste al crear la organización.

## Lo que tienes que hacer (una vez)

1. **Variables en Vercel**, proyecto contabflow, entornos *Production* y *Preview*:
   - `NEXT_PUBLIC_SENTRY_DSN`: está en Sentry → Settings → Projects → contabflow → Client Keys (DSN). No es secreta: viaja al navegador.
   - `SENTRY_AUTH_TOKEN`: créalo en Sentry → Settings → Auth Tokens (Organization Token). Márcala como *Sensitive* en Vercel y no la pegues en el chat. Sirve para subir los mapas de código al compilar. Sin ella todo funciona, pero los errores del navegador muestran código minificado.

   Si instalas la integración de Sentry desde el Marketplace de Vercel, ella crea estas variables sola.
2. **Vuelve a desplegar** staging y producción.
3. **Comprueba** con la ruta de prueba, protegida con el mismo `CRON_SECRET` del cron del SRI:

   ```bash
   curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://contabflow-git-staging-cesars-projects-317f968a.vercel.app/api/cron/sentry-prueba
   ```

   Responde `{"ok":true,"eventId":"…","entorno":"staging"}` y el error aparece en Sentry → Issues en menos de un minuto. Si responde 503, falta la DSN en ese entorno. Esta ruta reemplaza la `/sentry-example-page` y el `myUndefinedFunction()` que propone Sentry en su página de verificación.
4. **Alertas:** Sentry crea por defecto la alerta "nuevo problema → correo". Revisa en Alerts que llegue a tu correo. En el plan gratuito solo hay alertas por correo.
5. **Monitor de disponibilidad (punto 12):** Sentry → Uptime → *Add Uptime Monitor*:
   - URL `https://<dominio de producción>/api/health`
   - método GET
   - intervalo de 1 minuto
   - entorno `production`

   El plan gratuito incluye 1 monitor. Cuando tengas dominio propio, cambia la URL.

## Cupo del plan gratuito

5 000 errores al mes. Para no agotarlo:

- se ignoran errores de ruido (extensiones del navegador, cortes de red del usuario, redirecciones internas de Next);
- las trazas de rendimiento se muestrean al 5 % en producción.

Si un error se repite en bucle, Sentry lo agrupa en un solo problema, pero cada repetición cuenta. En ese caso, corrígelo o silencia ese problema en Sentry.

## Desarrollo local

Sin DSN o con `VERCEL_ENV` vacío (desarrollo), Sentry queda apagado: no envía nada.
