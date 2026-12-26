# Ruta Mayorista · PWA (Fase 2)

App móvil instalable para vender caminando por el Mercado Mayorista Textil de
Ambato. Todos los datos oficiales viven en **ContabFlow**; la app solo muestra
y envía por la API REST `/api/ruta/*` (Fase 1, ver `docs/ruta-mayorista-api.md`).

## Pantallas

- **Ruta:** plano del mercado con zoom/arrastre, asociaciones por color,
  buscador y clientes en orden de recorrido con su deuda; tocar un cliente
  abre su ficha (vender/cobrar) y se puede registrar cliente nuevo en cascada
  asociación → pasillo → bloque/local. En el Pasaje 1 de 9 de Octubre, aún sin
  numerar en el plano, se pide el número de placa.
- **Vender:** productos +/−, cliente de paso o buscado, contado/fiado/parcial,
  efectivo con vuelto, transferencia y Deuna (queda «por verificar»).
- **Cobrar:** deudores en orden de recorrido, abonos total/parcial con número
  de transacción obligatorio salvo efectivo; un número repetido lo bloquea el
  servidor.
- **Hoy:** carga del día, gasto, consumo/merma, cola por enviar con errores
  visibles y reintento manual, y cierre de caja/botellas.

## Offline real

El bootstrap (clientes, productos, catálogo, deudores, carga) se cachea en
IndexedDB y cada operación nace en una cola IndexedDB con UUID único y estado
«por enviar». Sin señal se vende y se cobra igual; al volver la señal la cola
se sincroniza sola reenviando el mismo UUID, y el servidor devuelve el
registro original si ya había entrado: nunca se duplica. Un rechazo de
validación queda visible con su motivo y no bloquea las demás operaciones.

## Autenticación

Login Firebase (correo/contraseña o Google) con persistencia local. La API
exige Bearer + cabecera `x-contabflow-session-id` de sesión activa registrada
y MFA según el rol: la PWA reutiliza el mecanismo de la app principal
(heartbeat a `/api/security/sessions` tras entrar; si el servidor responde
`MFA_REQUIRED`, pide el código de dos pasos contra `/api/security/mfa`).
Selector de empresa entre las membresías del usuario.

La PWA vive en otro origen, así que el monolito aplica CORS acotado
(`src/lib/ruta-cors.ts`) solo a `/api/ruta/*` y a los endpoints de entrada, y
solo para orígenes conocidos: `https://ruta.iatalenthub.com` (propuesto) y
localhost de desarrollo. Orígenes extra con `RUTA_CORS_ORIGINS` en el proyecto
principal, sin desplegar código.

## Variables de entorno

Ver `.env.example`: configuración pública de Firebase (mismos valores que la
app de clientes) y `NEXT_PUBLIC_CONTABFLOW_API_URL`.

## Desarrollo

```bash
npm install
npm run dev        # http://localhost:3001
npm test
npm run typecheck
npm run build
```

## Pendiente para desplegar (decisiones de César)

1. Crear el proyecto Vercel de esta app (Root Directory `apps/ruta`) y cargar
   las variables de `.env.example`.
2. Dominio definitivo (propuesto `ruta.iatalenthub.com`) y agregarlo a los
   dominios autorizados de Firebase Auth si difiere del propuesto.
3. Cuenta y rol de Johanna en ContabFlow (rol limitado a ruta recomendado;
   hoy la API acepta owner/admin/accountant/contador con plan Básico+).
4. Reconciliar el catálogo de ubicaciones de ContabFlow con el mercado real:
   la plantilla muestra 9 de Octubre con Pasajes 1–7 + Bloque Central y César
   corrigió que son seis pasajes. La app consume el catálogo de la API tal
   cual; no inventa otro.
5. Precios DXN finales y comprobante/régimen de la carpa (Fase 4).
