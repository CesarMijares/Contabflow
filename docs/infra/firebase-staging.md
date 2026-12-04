# Firebase de pruebas (`staging-contabflow`) separado de producción

| Entorno de Vercel | Proyecto de Firebase | Datos |
|---|---|---|
| Production (`contabflow.vercel.app`) | `ventafacil-i85em` | Reales de los clientes |
| Preview (cada rama / PR) | `staging-contabflow` | Solo de prueba |
| Local (`npm run dev`) | el que diga tu `.env.local` (usa el de pruebas) | — |

La app ya lee toda la configuración de Firebase de variables de entorno; no hay ids escritos en el código.

## 1. Consola de Firebase (`staging-contabflow`)
1. **Agregar app → Web**, apodo "ContabFlow staging", sin Hosting.
2. **Authentication**: activar Correo/contraseña y Google; Configuración → Acciones del usuario →
   protección contra enumeración de correos; Dominios autorizados → dominios del preview
   (Firebase no acepta comodines: cada rama tiene el suyo; conviene un alias fijo de Vercel).
3. **Firestore** → Crear base de datos en modo producción, en la misma región que producción.
4. **Configuración → Cuentas de servicio → Generar nueva clave privada** (borrar el archivo al terminar).

## 2. Vercel → Settings → Environment Variables (marcar SOLO "Preview")
`NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`,
`NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`, `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`,
`NEXT_PUBLIC_FIREBASE_APP_ID` (del bloque de la app web), `FIREBASE_SERVICE_ACCOUNT` (JSON completo),
`FIRMA_ENCRYPTION_KEY` (clave NUEVA, distinta a producción), `ADMIN_PANEL_EMAILS`.

Las mismas variables con los valores actuales quedan marcadas **solo "Production"**. Si alguna
estaba en "All Environments", editarla: si no, Preview sigue usando producción.

Cambiar variables no afecta despliegues hechos: hay que volver a desplegar el preview.

## 3. Reglas de Firestore en los dos proyectos
```
firebase deploy --only firestore:rules -P staging
firebase deploy --only firestore:rules -P production
```

## 4. Comprobar
`GET /api/health` en el preview debe responder `"firebase": {"configured": true, "match": true, "isStaging": true}`
y en producción `"isStaging": false`. `match: false` = el servidor y el navegador apuntan a proyectos distintos.

## 5. Cuentas de prueba en staging
Con `.env.local` del proyecto de pruebas (o `--credenciales clave-staging.json`):
```
npm run usuarios:prueba -- --correo pruebascontabflow@iatalenthub.com
```
