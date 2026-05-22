# ContabFlow Scanner Agent

Agente local minimo para Windows. Expone scanners WIA en `http://127.0.0.1:4567` para que ContabFlow pueda escanear facturas y documentos desde el navegador.

## Requisitos

- Windows.
- .NET SDK 8 o superior.
- Scanner instalado en Windows y visible para WIA.

## Ejecutar en desarrollo

```powershell
cd tools\contabflow-scanner-agent
dotnet run
```

Endpoints:

- `GET /health`
- `GET /devices`
- `POST /scan`

El contrato completo esta en `docs/local-scanner-agent-contract.md`.
La guia para instalacion de clientes esta en `docs/guia-instalacion-agente-scanner-contabflow.md`.

## Publicar paquete Windows

```powershell
cd tools\contabflow-scanner-agent
.\publish-win-x64.ps1
```

El ejecutable queda en:

```text
tools\contabflow-scanner-agent\dist\publish\win-x64
```

## Crear instalador para cliente

Genera un instalador `.exe` autoextraible con IExpress y un `.zip` de respaldo. No requiere permisos de administrador.

```powershell
cd tools\contabflow-scanner-agent
.\package-client-installer.ps1 -AllowedOrigins "http://localhost:3000,http://127.0.0.1:3000"
```

Salida:

```text
tools\contabflow-scanner-agent\dist\client\ContabFlowScannerAgentSetup-YYYYMMDD-HHMMSS.exe
tools\contabflow-scanner-agent\dist\client\ContabFlowScannerAgentSetup-YYYYMMDD-HHMMSS.zip
tools\contabflow-scanner-agent\dist\client\ContabFlowScannerAgentSetup-YYYYMMDD-HHMMSS.manifest.json
```

Cuando exista el dominio real de produccion, generar el instalador asi:

```powershell
.\package-client-installer.ps1 -AllowedOrigins "https://app.contabflow.com"
```

## Instalar para el usuario actual

No requiere permisos de administrador. Intenta crear una tarea programada para iniciar el agente cuando el usuario inicia sesion. Si Windows lo bloquea, usa el registro `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` como fallback.

```powershell
cd tools\contabflow-scanner-agent
.\install-current-user.ps1 -AllowedOrigins "https://TU-DOMINIO.com,http://localhost:3000"
```

Para verificar:

```text
http://127.0.0.1:4567/health
```

Tambien puedes verificar desde ContabFlow en `Configuracion > Scanner Local`, donde se valida agente activo, scanner detectado, ultima prueba y CORS del origen actual.

## Desinstalar

```powershell
cd tools\contabflow-scanner-agent
.\uninstall-current-user.ps1
```

Para borrar tambien los archivos instalados:

```powershell
.\uninstall-current-user.ps1 -RemoveFiles
```

## Configuracion

Variables opcionales:

- `CONTABFLOW_SCANNER_URL`: URL local del agente. Por defecto `http://127.0.0.1:4567`.
- `CONTABFLOW_ALLOWED_ORIGINS`: lista separada por comas. Por defecto `http://localhost:3000,http://127.0.0.1:3000`.
- `scanner-agent.settings.json`: archivo junto al ejecutable con `listenUrl` y `allowedOrigins`.

## Seguridad

Esta fase solo escucha en `127.0.0.1` y limita CORS a los origenes configurados. El archivo escaneado se devuelve al navegador y ContabFlow lo sube a sus APIs seguras con la sesion activa del usuario.

La siguiente fase debe agregar token temporal emitido por ContabFlow para evitar que otra pagina local invoque el agente.
