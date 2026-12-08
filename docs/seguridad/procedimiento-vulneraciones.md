# Procedimiento ante vulneraciones de seguridad de datos personales

Versión 1 — 8 de diciembre de 2026. Revisión legal pendiente.

Para caídas, errores del SRI y otras fallas del servicio sin datos personales afectados, ver `docs/operacion/procedimiento-incidentes.md`.

Este procedimiento dice qué hacer cuando se sospecha o se confirma que datos personales tratados por ContabFlow se vieron expuestos, alterados, perdidos o quedaron inaccesibles. Aplica a la aplicación, a sus proveedores y a cualquier persona con acceso administrativo.

> **Regla de oro:** el plazo legal empieza a correr desde que **tenemos constancia** del incidente, no desde que terminamos de investigarlo. Ante la duda, se abre el incidente y se empieza a contar.

---

## 1. Marco legal (resumen, verificar con el abogado)

| Obligación | Plazo | Fuente |
|---|---|---|
| Encargado → responsable | Máximo **2 días** desde que el encargado lo conoce, por correo electrónico salvo otro medio pactado | Art. 43 LOPDP; Res. SPDP-SPD-2026-0040-R |
| Responsable → Superintendencia de Protección de Datos Personales (SPDP) | Tan pronto sea posible y a más tardar en **5 días (término)** desde la constancia | Art. 43 LOPDP; Res. SPDP-SPD-2026-0040-R |
| Responsable → ARCOTEL y CSIRT correspondiente | Junto con la notificación a la SPDP (confirmar plazo y CSIRT competente) | Art. 43 LOPDP, reformado por la Ley Orgánica para el Fortalecimiento de la Ciberseguridad (R. O. 5.º Supl. 290, 22-may-2026) |
| Responsable → titulares afectados | **Sin dilación indebida** cuando haya riesgo para sus derechos | Art. 43 LOPDP (reformado); Res. SPDP-SPD-2026-0040-R |

- La notificación a la SPDP se hace por el sistema **SISPDP** (servicios.spdp.gob.ec), trámite **SPDP-TRA-004**. Otros canales solo si el sistema no está disponible. Guardar la constancia de recepción.
- No notificar a la SPDP o a los titulares es **infracción grave**.

### ¿En qué papel está ContabFlow?

Esto decide a quién avisamos y en qué plazo.

| Datos afectados | Papel de ContabFlow | A quién notifica ContabFlow |
|---|---|---|
| Cuentas de usuario de ContabFlow (nombre, correo, sesiones, IP), datos de suscripción y pagos, tickets de soporte | **Responsable** | SPDP (5 días), ARCOTEL/CSIRT y titulares afectados |
| Datos que cada empresa cliente carga para su operación (sus clientes, proveedores, empleados, comprobantes, asientos) | **Encargado** | **A cada empresa cliente afectada, en máximo 2 días.** La empresa cliente es quien notifica a la SPDP y a sus titulares; ContabFlow le entrega la información y la colaboración necesarias |

Si un incidente toca los dos tipos de datos, se siguen las dos rutas.

### Tipos de vulneración (Res. SPDP-SPD-2026-0040-R)

- **Confidencialidad:** alguien no autorizado accede a los datos o los ve. Se considera permanente.
- **Integridad:** los datos se alteran o corrompen sin autorización. Puede ser temporal o permanente.
- **Disponibilidad:** los datos se pierden o quedan inaccesibles. Puede ser temporal o permanente.

Un mismo incidente puede ser de varios tipos.

---

## 2. Roles

ContabFlow hoy lo opera una sola persona, así que los roles recaen en el mismo responsable hasta que haya equipo.

| Rol | Persona | Función |
|---|---|---|
| Responsable del incidente | César Mijares | Decide, coordina, firma las notificaciones |
| Delegado / asesor de protección de datos | Abogado externo (pendiente de designar) | Valida la evaluación de riesgo y el texto de las notificaciones |
| Soporte técnico | César Mijares (y Claude como asistente) | Contención, evidencia y recuperación |

Contacto de emergencia del abogado: _completar_.

---

## 3. Cómo se detecta un incidente

Cualquiera de estas señales abre el procedimiento:

- Alerta de **Sentry** con errores inusuales de acceso, permisos o volumen.
- Caída en **Better Stack** o en el monitor de Sentry que no se explique por un despliegue.
- Aviso de un proveedor (Vercel, Google, Resend, Sentry, Stripe, Datafast) sobre un incidente en su lado.
- Reporte de un cliente o de un tercero (correo a soporte, redes, investigador de seguridad).
- Hallazgo en la colección `auditoria` o en las sesiones de usuarios (accesos desde lugares o dispositivos anómalos).
- Una llave, secreto o archivo `.env` publicado por error (repositorio, chat, captura de pantalla).
- Pérdida o robo de un equipo con sesión abierta o con llaves guardadas.

---

## 4. Pasos

### Paso 1 — Registrar (primeros 30 minutos)

1. Abrir un registro de incidente con la plantilla de la sección 6. **Anotar la fecha y hora de constancia**: desde ahí corren los plazos.
2. Calcular las fechas límite y anotarlas:
   - Encargado → cliente: constancia + 2 días.
   - SPDP: constancia + 5 días hábiles.
3. No borrar nada todavía. La evidencia se pierde fácil (los logs de funciones de Vercel en el plan Hobby solo se conservan **1 hora**).

### Paso 2 — Contener (primeras horas)

Elegir solo lo que aplique al incidente:

| Situación | Acción |
|---|---|
| Llave o secreto expuesto | Rotarlo **ya** en su proveedor y actualizar la variable en Vercel (Production y Preview), luego redesplegar desde `main`. Variables críticas: `FIREBASE_SERVICE_ACCOUNT`, `CRON_SECRET`, `RESEND_API_KEY`, `SENTRY_AUTH_TOKEN`, llaves de Stripe y Datafast, llave de Gemini. Revocar después la llave vieja. |
| Cuenta de usuario comprometida | Deshabilitar el usuario en Firebase Authentication, revocar sus sesiones y obligar a cambiar contraseña y a reinscribir 2FA. |
| Sesiones posiblemente robadas (llave de Firebase expuesta, equipo perdido, acceso indebido) | Revocar todas las sesiones del alcance con `npx tsx scripts/seguridad/revocar-sesiones.ts --proyecto ventafacil-i85em --produccion --todos --motivo "CF-AAAA-NN"` (o `--empresa <id>` / `--usuario <uid>`). Correrlo primero **sin** `--confirmar` para ver cuántas sesiones afecta. Las APIs las rechazan en máximo 30 s; el token actual de Firebase vence en máximo 1 hora. Todos los usuarios afectados tendrán que volver a iniciar sesión. |
| Acceso indebido en curso | Activar el modo de ataque o bloquear IPs en el firewall de Vercel; si hace falta, pausar el proyecto en Vercel (deja la app fuera de línea). |
| Certificado de firma electrónica (.p12) expuesto | Avisar al cliente para que revoque la firma con su entidad certificadora y suba una nueva. |
| Fallo de un proveedor | Seguir el aviso del proveedor y pedirle el detalle por escrito. |
| Pérdida de datos | Detener escrituras si se puede y seguir `docs/infra/respaldos-firestore.md` para restaurar. Mientras Blaze no esté activo **no hay respaldos administrados**. |

### Paso 3 — Conservar evidencia

Exportar o capturar antes de que se pierda:

- Logs de Vercel del periodo (descargarlos ya, por la retención de 1 hora).
- Eventos de Sentry relacionados (enlace y ID).
- Documentos de la colección `auditoria` y de las sesiones afectadas.
- Correos o mensajes de quien reportó.
- Capturas de pantalla con fecha y hora.

Guardar todo en una carpeta privada, **fuera del repositorio**.

### Paso 4 — Evaluar el riesgo (antes del día 2)

Responder en el registro:

1. ¿Qué datos se afectaron? ¿Hay datos sensibles (salud, cédulas, datos financieros, firmas electrónicas)?
2. ¿Cuántos titulares y cuántas empresas cliente?
3. ¿Qué tipo de vulneración es (confidencialidad, integridad, disponibilidad)? ¿Es temporal o permanente?
4. ¿ContabFlow actuó como responsable o como encargado para esos datos?
5. ¿Qué daño puede sufrir el titular (fraude, suplantación, pérdida económica, exposición)?
6. ¿Los datos estaban cifrados o eran inútiles para un tercero?

Clasificar:

- **Riesgo bajo:** sin datos personales comprometidos, o datos que nadie no autorizado pudo leer. Igual se registra.
- **Riesgo con efecto en los titulares:** cualquier otro caso. Se notifica.

Si hay duda, se notifica.

### Paso 5 — Notificar

**a) Si ContabFlow es encargado** (datos de una empresa cliente): correo al dueño o administrador de cada empresa afectada **dentro de 2 días**, con la plantilla 7.1. Ofrecer la información que necesite para su propia notificación.

**b) Si ContabFlow es responsable:**

1. **SPDP**, por SISPDP (trámite SPDP-TRA-004), dentro de 5 días. Guardar la constancia.
2. **ARCOTEL y CSIRT** según el artículo 43 reformado. Confirmar con el abogado el canal y el CSIRT competente.
3. **Titulares afectados**, sin dilación indebida, por sus canales habituales (correo de la cuenta y aviso dentro de la app), con la plantilla 7.2.
4. Si el incidente afecta la disponibilidad del servicio, publicar un aviso en la página de estado (contabflow.betteruptime.com).

Si no se tiene toda la información dentro del plazo, notificar con lo que se sepa y completar después.

### Paso 6 — Recuperar y cerrar

1. Corregir la causa (código, configuración, permisos o proveedor).
2. Verificar que el arreglo funciona (prueba, despliegue, revisión de logs).
3. Completar el registro: causa raíz, medidas tomadas, fechas de cada notificación y constancias.
4. Revisión posterior en máximo 15 días: qué falló, qué se cambia y quién lo hace. Actualizar este procedimiento si hace falta.

---

## 5. Contactos

| Entidad | Canal |
|---|---|
| SPDP | SISPDP — servicios.spdp.gob.ec (trámite SPDP-TRA-004) |
| ARCOTEL / CSIRT | _Confirmar canal vigente con el abogado_ |
| Vercel | Panel de Vercel → Help |
| Google Cloud / Firebase | Firebase Console → Soporte |
| Sentry | sentry.io → Help |
| Resend | resend.com → Support |
| Stripe / Datafast | Panel de cada pasarela |
| Abogado | _completar_ |

---

## 6. Plantilla de registro de incidente

Copiar en un documento privado por cada incidente. Los registros llenos **no van al repositorio**.

```
Incidente n.º:            CF-AAAA-NN
Fecha y hora de constancia:
Cómo se detectó:
Quién lo detectó:
Descripción:
Sistemas afectados:
Tipo:                     confidencialidad / integridad / disponibilidad
Temporal o permanente:
Datos afectados:
¿Datos sensibles?:
N.º de titulares:
N.º de empresas cliente:
Papel de ContabFlow:      responsable / encargado / ambos
Riesgo:                   bajo / con efecto en titulares
Fechas límite:            clientes (2 días): ______  SPDP (5 días): ______
Contención aplicada:
Evidencia guardada en:
Notificaciones:
  - Empresas cliente:     fecha / medio / constancia
  - SPDP:                 fecha / n.º de constancia
  - ARCOTEL / CSIRT:      fecha / constancia
  - Titulares:            fecha / medio
Causa raíz:
Medidas correctivas:
Fecha de cierre:
Revisión posterior:
```

---

## 7. Plantillas de comunicación

### 7.1 A una empresa cliente (ContabFlow como encargado)

> **Asunto:** Aviso de incidente de seguridad que afecta datos de [EMPRESA] en ContabFlow
>
> Estimado/a [NOMBRE]:
>
> Le informamos que el [FECHA] detectamos un incidente de seguridad que afecta datos que su empresa tiene registrados en ContabFlow.
>
> - **Qué ocurrió:** [DESCRIPCIÓN BREVE]
> - **Datos afectados:** [TIPOS DE DATOS Y CANTIDAD APROXIMADA]
> - **Periodo:** [FECHA O PERIODO ESTIMADO]
> - **Medidas que tomamos:** [CONTENCIÓN Y CORRECCIÓN]
>
> Como responsable del tratamiento de esos datos, su empresa podría tener que notificar a la Superintendencia de Protección de Datos Personales y a los titulares afectados. Le entregaremos toda la información que necesite para hacerlo. Para cualquier consulta, responda a este correo o escriba a [CONTACTO].
>
> Atentamente,
> ContabFlow

### 7.2 A titulares afectados (ContabFlow como responsable)

> **Asunto:** Aviso importante sobre la seguridad de tus datos en ContabFlow
>
> Hola [NOMBRE]:
>
> El [FECHA DE DETECCIÓN] detectamos un incidente de seguridad que afectó algunos de tus datos en ContabFlow.
>
> - **Qué pasó:** [NATURALEZA DE LA VULNERACIÓN, EN LENGUAJE SENCILLO]
> - **Qué datos tuyos se vieron afectados:** [LISTA]
> - **Qué hicimos:** [MEDIDAS ADOPTADAS]
> - **Qué te recomendamos hacer:** [p. ej., cambiar tu contraseña, revisar la verificación en dos pasos, desconfiar de correos que pidan tus datos]
>
> Ya informamos a la Superintendencia de Protección de Datos Personales. Si tienes preguntas, escríbenos a [CONTACTO].
>
> Equipo de ContabFlow

---

## 8. Brechas conocidas de este procedimiento

Estas limitaciones están identificadas y tienen punto propio en la lista de lanzamiento:

1. **Respaldos:** sin el plan Blaze no hay recuperación administrada de Firestore (puntos 8 a 10).
2. **Retención de logs:** Vercel Hobby guarda los logs de funciones solo 1 hora. Hace falta un destino de logs con más retención para poder investigar.
3. **Contrato de encargo con los clientes (punto 28):** debe incluir el compromiso de avisar en 2 días y el medio de aviso.
4. **Simulacro:** hacer una prueba en seco de este procedimiento antes del lanzamiento.
