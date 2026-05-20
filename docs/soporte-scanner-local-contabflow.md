# Flujo de soporte tecnico para scanner local ContabFlow

Este documento define el procedimiento de soporte para instalar, validar y diagnosticar el agente local de scanner en equipos de clientes.

## Alcance

El agente local permite que el navegador escanee documentos desde Windows usando WIA. El servidor de Vercel no accede al scanner del cliente; la comunicacion ocurre entre el navegador del usuario y `http://127.0.0.1:4567`.

## Archivos de entrega

- `ContabFlowScannerAgentSetup.exe`: instalador recomendado para cliente no tecnico.
- `ContabFlowScannerAgentSetup.zip`: respaldo para soporte tecnico.
- `docs/guia-instalacion-agente-scanner-contabflow.md`: guia de instalacion.

## Instalacion asistida

1. Confirmar que el scanner aparece instalado en Windows.
2. Ejecutar `ContabFlowScannerAgentSetup.exe`.
3. Esperar el mensaje de instalacion completada.
4. Abrir en navegador:

```text
http://127.0.0.1:4567/health
```

5. Confirmar que responde `ok: true`.
6. Abrir:

```text
http://127.0.0.1:4567/devices
```

7. Confirmar que aparece al menos un dispositivo.
8. Entrar en ContabFlow > Configuracion > Scanner Local.
9. Presionar `Probar conexion`.
10. Confirmar:

- agente activo
- scanner detectado
- CORS valido

## Prueba desde produccion

Cuando exista dominio real:

1. Generar instalador con el dominio real:

```powershell
.\package-client-installer.ps1 -AllowedOrigins "https://app.contabflow.com"
```

2. Instalar en el equipo del cliente.
3. Abrir ContabFlow desde `https://app.contabflow.com`.
4. Entrar en `/scanner-diagnostico`.
5. Validar:

- agente activo
- scanner detectado
- CORS valido

Si CORS falla, el instalador fue generado con un origen incorrecto o el usuario esta entrando desde otra URL.

## Diagnostico rapido

| Sintoma | Causa probable | Accion |
| --- | --- | --- |
| `/health` no abre | Agente apagado | Reiniciar sesion de Windows o ejecutar instalador otra vez |
| `/devices` sale vacio | Driver WIA no detecta scanner | Revisar scanner en Windows, cable, energia o driver |
| CORS invalido | Dominio no permitido | Regenerar instalador con `AllowedOrigins` correcto |
| Escanea pero no sube | Archivo muy grande o sesion vencida | Reducir resolucion o iniciar sesion otra vez |
| Windows bloquea tarea programada | Restriccion del equipo | El instalador usa fallback `HKCU Run` |

## Pendientes operativos

- Definir URL real de produccion.
- Configurar dominio en Vercel.
- Regenerar instalador con `AllowedOrigins` de produccion.
- Probar `/scanner-diagnostico` desde la URL real.
