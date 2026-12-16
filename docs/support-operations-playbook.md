# Playbook de soporte operativo

Este documento define como responder problemas comunes sin depender del dominio final.

## Canal de soporte (ítem 55)

**Horario:** lunes a viernes de 8:30 a 17:30 (Ecuador), excepto feriados nacionales. Los plazos corren solo
dentro del horario (`src/lib/support-hours.ts`). Cada diciembre, cargar los feriados del año siguiente ahí
mismo: la bandeja avisa desde noviembre si faltan.

| Prioridad | Primera respuesta | Solución objetivo |
|---|---|---|
| Crítica (no puedo facturar ni entrar) | 1 hora hábil | 1 día hábil |
| Alta (un proceso importante no funciona) | 4 horas hábiles | 2 días hábiles |
| Normal (hay una forma de seguir) | 1 día hábil | 3 días hábiles |
| Baja (consulta o sugerencia) | 2 días hábiles | 5 días hábiles |

**Canales:** ticket en la app (`/soporte`), WhatsApp (enlace wa.me, sin API de Meta), correo y la página de estado.
Quien no puede entrar llega a `/contacto` desde «¿No puedes entrar?» en el inicio de sesión.

**Reglas de la bandeja (`https://admin.iatalenthub.com/soporte`, solo equipo interno con rol y MFA):**
1. La prioridad la propone el cliente con tres preguntas; confírmala o cámbiala al revisar. El plazo se recalcula
   desde la hora en que llegó el caso.
2. Solo una respuesta escrita al cliente cuenta como primera respuesta. El borrador con IA no la cuenta.
3. Un caso que llega por WhatsApp, correo o llamada se registra con «Registrar un caso», con la hora real.
4. Nunca pedir contraseñas ni la clave de la firma electrónica.

**Configuración (una sola vez):**
1. Cloudflare Email Routing en iatalenthub.com: `soporte@iatalenthub.com` → tu Gmail.
2. Resend: dominio iatalenthub.com verificado (para los avisos automáticos).
3. Gmail → Configuración → Cuentas → «Enviar como» `soporte@iatalenthub.com`, con el servidor SMTP de Resend
   (`smtp.resend.com`, usuario `resend`, contraseña = una llave de Resend con permiso de envío).
4. Variables en Vercel (Production y Preview):
   - `NEXT_PUBLIC_SUPPORT_EMAIL` = `soporte@iatalenthub.com` (correo público; con el dominio propio pasa a `soporte@contabflow.com`).
   - `NEXT_PUBLIC_SUPPORT_WHATSAPP` = número con código de país, solo dígitos (ej. `5939XXXXXXXX`).
   - `SUPPORT_NOTIFY_EMAIL` = bandeja que recibe los avisos de tickets nuevos y por vencer (opcional; por defecto el correo público).
5. El recordatorio «por vencer» corre con el cron de reintentos del SRI (cada 15 minutos por GitHub Actions).

## Login y sesiones

1. Revisar si Firebase Auth responde.
2. Revisar `/api/security/sessions`.
3. Revisar si el usuario existe en `/usuarios/{uid}`.
4. Revisar empresa activa y plan activo.
5. Revisar historial de seguridad en Configuracion.

## Scanner local

1. Abrir `http://127.0.0.1:4567/health`.
2. Si no responde, reinstalar agente.
3. Abrir `/scanner-diagnostico`.
4. Confirmar CORS valido.
5. Confirmar dispositivo WIA detectado.

## Compras

1. Verificar proveedor activo.
2. Verificar productos y cuentas contables.
3. Revisar error API en consola.
4. Confirmar asiento automatico creado.
5. Confirmar CxP e inventario.

## Billing

1. Revisar `billing_transactions`.
2. Revisar `billing_audit_log`.
3. Revisar plan en empresa.
4. Revisar `planActivatedAt` y `planExpiresAt`.
5. Revisar fuente: `stripe`, `datafast` o `manual`.

## Tributario

1. Validar periodo.
2. Revisar documentos anulados.
3. Revisar trazabilidad.
4. Recalcular 104/102.
5. Exportar evidencia si aplica.

## Backup/restore

1. Ejecutar backup antes de restaurar.
2. Confirmar cantidad de documentos exportados.
3. Restaurar solo en empresa objetivo.
4. Revisar historial.
5. Revisar auditoria.

## Verificacion antes de release

Comando rapido sin build ni pruebas:

```powershell
npm run release:check
```

Pruebas contables/API:

```powershell
npm run test:accounting
```

Comando completo con build SaaS y landing:

```powershell
npm run release:check:full
```

Si falla:

1. Corregir el primer error.
2. Repetir el comando.
3. No publicar hasta que pase completo.
