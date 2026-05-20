# Guia de instalacion del agente local de scanner ContabFlow

Esta guia es para clientes que necesitan escanear facturas de compra, facturas de venta u otros documentos desde ContabFlow usando un scanner conectado a Windows.

## Que instala

El agente local de scanner es una aplicacion pequena para Windows que escucha solo en:

```text
http://127.0.0.1:4567
```

ContabFlow no controla el hardware directamente desde internet. El navegador del usuario habla con este agente local y luego ContabFlow sube el documento escaneado a sus APIs seguras.

## Requisitos

- Windows 10 o Windows 11.
- Scanner instalado en Windows.
- El scanner debe aparecer en los dispositivos de Windows y ser compatible con WIA.
- Usuario con sesion iniciada en ContabFlow.

## Instalacion recomendada para clientes

El cliente no tecnico debe recibir este archivo:

```text
ContabFlowScannerAgentSetup.exe
```

Pasos:

1. Descargar el instalador.
2. Dar doble clic en `ContabFlowScannerAgentSetup.exe`.
3. Esperar el mensaje de instalacion completada.
4. Abrir ContabFlow.
5. Entrar en `Configuracion > Scanner Local`.
6. Presionar `Probar conexion`.

El instalador configura el agente para el usuario actual y no necesita permisos de administrador.

## Instalacion manual para desarrollo

1. Cerrar ContabFlow en el navegador.
2. Abrir PowerShell en la carpeta del agente.
3. Ejecutar:

```powershell
cd tools\contabflow-scanner-agent
.\install-current-user.ps1 -AllowedOrigins "http://localhost:3000,http://127.0.0.1:3000"
```

El instalador publica el agente, lo copia a:

```text
%LOCALAPPDATA%\ContabFlow\ScannerAgent
```

Luego intenta crear una tarea programada para iniciar el agente al iniciar sesion. Si Windows bloquea la tarea programada, registra el inicio automatico en:

```text
HKCU\Software\Microsoft\Windows\CurrentVersion\Run
```

## Verificacion manual

Abrir en el navegador:

```text
http://127.0.0.1:4567/health
```

Una respuesta correcta se ve similar a:

```json
{
  "ok": true,
  "version": "0.1.0",
  "scannerProvider": "wia",
  "wiaAvailable": true,
  "listenUrl": "http://127.0.0.1:4567"
}
```

Para ver scanners detectados:

```text
http://127.0.0.1:4567/devices
```

## Diagnostico desde ContabFlow

Entrar en:

```text
Configuracion > Scanner Local
```

La pantalla valida:

- Agente activo.
- Scanner detectado.
- Ultima prueba realizada.
- Origen actual del navegador.
- CORS entre ContabFlow y `127.0.0.1`.

Si la pantalla muestra CORS valido, el navegador puede usar el agente local desde ese origen.

## Produccion en Vercel

En produccion el servidor de Vercel no se conecta al scanner del cliente. El flujo correcto es:

1. El usuario abre ContabFlow desde el dominio de produccion.
2. El navegador llama a `http://127.0.0.1:4567`.
3. El agente local escanea el documento.
4. El navegador sube el archivo a las APIs seguras de ContabFlow.

Por eso el dominio real de produccion debe estar permitido en el agente local.

## Crear paquete distribuible

Desde el proyecto:

```powershell
cd tools\contabflow-scanner-agent
.\package-client-installer.ps1 -AllowedOrigins "http://localhost:3000,http://127.0.0.1:3000"
```

El instalador queda en:

```text
tools\contabflow-scanner-agent\dist\client\ContabFlowScannerAgentSetup.exe
```

Tambien se genera un `.zip` de respaldo con los mismos archivos.

## Pendiente para produccion

- Definir el dominio real de ContabFlow.
- Configurar `CONTABFLOW_ALLOWED_ORIGINS` o `scanner-agent.settings.json` con el dominio real.
- Regenerar `ContabFlowScannerAgentSetup.exe` con el dominio real.

Ejemplo futuro:

```powershell
.\install-current-user.ps1 -AllowedOrigins "https://app.contabflow.com"
```

## Desinstalacion

```powershell
cd tools\contabflow-scanner-agent
.\uninstall-current-user.ps1
```

Para eliminar tambien los archivos instalados:

```powershell
.\uninstall-current-user.ps1 -RemoveFiles
```

## Solucion de problemas

- Si `/health` no abre, el agente no esta iniciado.
- Si `/devices` no muestra dispositivos, revisar el driver del scanner en Windows.
- Si ContabFlow muestra error de CORS, reinstalar o actualizar `scanner-agent.settings.json` con el origen correcto.
- Si el scanner escanea pero el archivo no aparece, reducir resolucion o probar otro modo de color.
