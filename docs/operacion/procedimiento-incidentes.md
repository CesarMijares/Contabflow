# Procedimiento ante incidentes del servicio

Versión 1 — 8 de diciembre de 2026.

Este procedimiento es para las fallas del servicio: caídas, lentitud, errores al emitir o problemas de un proveedor. Si además hay datos personales expuestos, alterados o perdidos, se sigue **también** `docs/seguridad/procedimiento-vulneraciones.md`, que tiene plazos legales propios.

> **Regla de oro:** primero restablecer el servicio, después investigar. Y avisar a los clientes **antes** de que ellos nos avisen a nosotros.

---

## 1. Severidad

| Nivel | Qué es | Ejemplos | Responder en | Avisar en la página de estado |
|---|---|---|---|---|
| **S1 Crítico** | Nadie puede usar ContabFlow, o hay riesgo para los datos | App caída, error en todas las pantallas, base de datos inaccesible, filtración | 15 min | Sí, de inmediato |
| **S2 Alto** | Una función clave no funciona para todos | No se puede emitir al SRI, no llegan los correos, falla el inicio de sesión o el cobro | 1 h | Sí |
| **S3 Medio** | Falla parcial o lentitud | Un reporte falla, una empresa con problemas, la app lenta | 4 h hábiles | Opcional |
| **S4 Bajo** | Molestia menor, con alternativa | Texto equivocado, error visual | Siguiente día hábil | No |

Ante la duda, se elige el nivel más alto. Siempre se puede bajar después.

Los tiempos son una **propuesta** y se ajustan cuando definas el punto 55 (canal de soporte y tiempos de respuesta).

---

## 2. Cómo nos enteramos

- **Correo de Sentry:** error nuevo o pico de errores.
- **Correo de Better Stack o del monitor de Sentry:** `/api/health` o `/login` no responden tras 3 intentos.
- **Avisos de la cola de reintentos del SRI** (comprobantes que el SRI no respondió).
- **Un cliente** que escribe a soporte.
- **Aviso de un proveedor:** Vercel, Google Cloud, Resend, Datafast o el SRI.

Páginas de estado de los proveedores, para descartar que la falla sea de ellos:

| Proveedor | Página |
|---|---|
| Vercel | vercel-status.com |
| Google Cloud / Firebase | status.firebase.google.com |
| Resend | resend-status.com |
| Sentry | status.sentry.io |
| SRI | Avisos en sri.gob.ec y en sus redes |

---

## 3. Pasos

1. **Confirmar.** Abrir `https://contabflow.vercel.app/api/health` y la app con una cuenta de prueba. Si `/api/health` responde `ok: true` pero la app falla, el problema está en una función concreta y no en toda la app.
2. **Clasificar** según la tabla de severidad y anotar la hora de inicio.
3. **Avisar.** En S1 y S2, publicar un reporte en la página de estado (sección 5) en menos de 15 minutos, aunque todavía no se sepa la causa.
4. **Restablecer** con la guía del caso (sección 4).
5. **Comprobar** que funcione: health, inicio de sesión, crear una factura en staging y emitirla, y revisar Sentry.
6. **Cerrar el aviso** en la página de estado con un mensaje de resolución.
7. **Revisión posterior.** En S1 y S2, máximo en 3 días: qué pasó, por qué, cuánto duró, a quiénes afectó y qué se cambia para que no se repita. Se guarda en `docs/operacion/incidentes/AAAA-MM-DD-titulo.md`, **sin datos personales**.

---

## 4. Guías por caso

### 4.1 La app no carga o falla en todas partes (S1)

1. Ir a Vercel → **Deployments** y revisar si el último despliegue de producción coincide con el inicio de la falla.
2. Si coincide, **volver a la versión anterior**: abrir el despliegue anterior **de la rama main** que funcionaba → **⋯ → Promote to Production** (en Hobby, o *Instant Rollback* en Pro).
   - **Nunca** promover un despliegue de la rama staging: usa la base de staging y las variables equivocadas (lo que pasó el 7-dic-2026).
3. Si no coincide con un despliegue, revisar:
   - la página de estado de Vercel y de Firebase;
   - Vercel → **Logs** (en Hobby solo guarda 1 hora: revisar **ya**);
   - Sentry → **Issues**, ordenado por los más recientes.
4. Si una variable de entorno cambió o vence (`FIREBASE_SERVICE_ACCOUNT`, `CRON_SECRET`), corregirla en Vercel y **volver a desplegar desde main**.

### 4.2 El SRI no responde o rechaza (S2)

1. Confirmar si el problema es del SRI: ¿falla para todas las empresas o solo para una?
2. **Si es del SRI**, ContabFlow deja los comprobantes en la cola de reintentos y los reenvía solo (cron diario de Vercel, más el de GitHub Actions cada 15 minutos si está activo). No hay que volver a emitirlos.
   - Marcar **"Facturación electrónica SRI"** como *Degradado* en la página de estado, con el mensaje 6.2.
   - Cuando el SRI se normalice, revisar que la cola se vacíe y cerrar el aviso.
3. **Si es una sola empresa**, revisar la causa por el código del error:
   - **Firma vencida o contraseña de la firma incorrecta:** el cliente debe subir una firma vigente en Configuración fiscal.
   - **Error 45, secuencial registrado:** subir el "Secuencial actual" por encima del último que usó, como se hizo el 7-dic-2026 en pruebas. En producción, primero consultar el último secuencial en SRI en línea. **Antes de subirlo, confirmar que el comprobante original no quedó autorizado.**
   - **Ambiente equivocado:** revisar si la empresa está en pruebas o en producción.
4. Sobre la validez de los comprobantes que quedaron sin autorizar mientras el SRI estaba caído, y sus plazos de envío, consultar al contador o al abogado. No dar esa respuesta al cliente sin confirmarla.

### 4.3 No llegan los correos (S2)

1. En Resend → **Emails**, ver si los envíos aparecen como *Delivered*, *Bounced* o no aparecen.
2. Si no aparecen, revisar en Vercel que `RESEND_API_KEY` y `EMAIL_FROM` estén en **Production** y que el último despliegue sea posterior al cambio.
3. Si aparecen rebotados, revisar que el dominio siga **Verified** en Resend → **Domains** (registros DNS).
4. Marcar **"Correos"** como *Degradado* en la página de estado. Los comprobantes siguen siendo válidos: el cliente puede descargar el RIDE y el XML desde la app.

### 4.4 Falla el inicio de sesión (S1 o S2)

1. Revisar la página de estado de Firebase (Authentication).
2. Revisar en Sentry los errores de `/api/security/sessions` y de verificación en dos pasos.
3. Si el problema es la llave de Firebase (`FIREBASE_SERVICE_ACCOUNT`), reemplazarla en Vercel y volver a desplegar. Si la llave se **expuso**, también aplica el procedimiento de vulneraciones y la revocación de sesiones (`scripts/seguridad/revocar-sesiones.ts`).

### 4.5 Falla el cobro (S2)

1. Revisar en el panel de Datafast si los pagos llegan.
2. Revisar en Sentry los errores de `/api/billing/datafast/*`.
3. Mientras tanto, ofrecer **transferencia o depósito** (Planes → "Pagar por depósito o transferencia").
4. Si a un cliente se le venció el plan por la falla, **extenderle el plan desde el panel de administración** cuando pague. Que no pierda acceso por un problema nuestro.

### 4.6 Base de datos: datos perdidos o alterados (S1)

1. Detener lo que esté escribiendo mal: volver a la versión anterior (4.1) o pausar la función.
2. **Mientras Blaze no esté activo no hay respaldos administrados.** La única copia es el respaldo JSON que cada empresa descargó desde Configuración General o Mi suscripción.
3. Con Blaze activo, seguir `docs/infra/respaldos-firestore.md` (restauración en una base nueva y comparación con `comparar-bases.ts`).
4. Aplicar también el procedimiento de vulneraciones (es una vulneración de integridad o de disponibilidad).

### 4.7 Lentitud (S3)

1. Revisar en Sentry las transacciones más lentas.
2. Revisar el consumo de Firestore en la consola de Firebase. Las lecturas de colecciones completas (punto 47 de la lista) son la causa más probable con clientes reales.

---

## 5. Página de estado

`https://contabflow.betteruptime.com`, administrada en Better Stack.

- **Aplicación web** e **Inicio de sesión** cambian solos cuando falla su monitor.
- **Facturación electrónica SRI** y **Correos** se cambian **a mano**: Better Stack → Status pages → ContabFlow → **Status reports → Create**, elegir el componente y el estado (*Degradado* o *Caído*).
- Publicar una actualización al menos **cada hora** mientras dure un S1 o un S2, aunque no haya novedades.

---

## 6. Mensajes listos

### 6.1 Inicio de un incidente
> **Estamos revisando un problema con [COMPONENTE]**
> Desde las [HORA] algunos clientes no pueden [ACCIÓN]. Ya estamos trabajando en ello. Tus datos están seguros. Publicaremos una actualización antes de las [HORA + 1 h].

### 6.2 Falla del SRI
> **Demoras en la autorización del SRI**
> Los servidores del SRI están respondiendo con demora. Tus comprobantes quedan en cola y ContabFlow los reenvía automáticamente cuando el servicio se normaliza. No necesitas volver a emitirlos.

### 6.3 Actualización
> **Actualización [HORA]:** identificamos la causa: [CAUSA EN LENGUAJE SENCILLO]. Estamos [ACCIÓN]. Próxima actualización antes de las [HORA].

### 6.4 Resuelto
> **Resuelto:** desde las [HORA], [COMPONENTE] funciona con normalidad. La falla duró [DURACIÓN] y se debió a [CAUSA]. Si todavía ves algún problema, escríbenos a soporte. Lamentamos las molestias.

### 6.5 Respuesta a un cliente por soporte
> Hola [NOMBRE], gracias por avisarnos. Estamos al tanto de un problema con [COMPONENTE] desde las [HORA] y ya estamos trabajándolo. Puedes seguir el avance en contabflow.betteruptime.com. Te escribimos apenas esté resuelto.

---

## 7. Plantilla de revisión posterior

```
Incidente:        AAAA-MM-DD — título
Severidad:        S1 / S2 / S3
Inicio / detección / resolución:   hh:mm / hh:mm / hh:mm  (duración)
Cómo se detectó:
Qué vieron los clientes:
Empresas afectadas (cantidad):
Causa raíz:
Qué se hizo para restablecer:
¿Hubo datos personales afectados?:  no / sí → procedimiento de vulneraciones
Qué cambiamos para que no se repita:   (acción, responsable, fecha)
```

---

## 8. Antes del lanzamiento

- Hacer un simulacro: volver a una versión anterior en staging, publicar y cerrar un reporte de prueba en la página de estado.
- Confirmar que los avisos de Sentry y Better Stack lleguen a un correo que revisas en el celular.
- Definir los tiempos de respuesta reales (punto 55) y ajustar la tabla de severidad.
