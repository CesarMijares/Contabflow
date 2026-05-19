# Contrato del agente local de scanner ContabFlow

El navegador no puede controlar scanners WIA/TWAIN directamente. ContabFlow espera un agente local en Windows escuchando en:

```text
http://127.0.0.1:4567
```

El agente debe habilitar CORS para el origen web de ContabFlow.

## GET /health

Respuesta:

```json
{
  "ok": true,
  "version": "0.1.0",
  "platform": "Microsoft Windows ...",
  "scannerProvider": "wia",
  "wiaAvailable": true,
  "listenUrl": "http://127.0.0.1:4567"
}
```

## GET /devices

Respuesta:

```json
{
  "devices": [
    {
      "id": "wia:scanner-id",
      "name": "HP ScanJet",
      "kind": "wia",
      "isDefault": true
    }
  ]
}
```

## POST /scan

Solicitud:

```json
{
  "deviceId": "wia:scanner-id",
  "documentType": "purchase-invoice",
  "format": "jpeg",
  "colorMode": "grayscale",
  "resolutionDpi": 150
}
```

Respuesta recomendada:

- `Content-Type: image/jpeg` con el binario del documento escaneado.

Para facturas se recomienda `jpeg` a `150 DPI` en escala de grises para mantener el archivo por debajo del limite de carga de 10 MB.

Respuesta alternativa:

```json
{
  "fileName": "documento-escaneado.png",
  "contentType": "image/png",
  "base64": "..."
}
```

## Implementacion local

El agente minimo vive en:

```text
tools/contabflow-scanner-agent
```

Ejecutar:

```powershell
cd tools\contabflow-scanner-agent
dotnet run
```

Instalacion para usuario final:

```powershell
cd tools\contabflow-scanner-agent
.\install-current-user.ps1 -AllowedOrigins "https://TU-DOMINIO.com,http://localhost:3000"
```

Esto publica el agente, lo copia a `%LOCALAPPDATA%\ContabFlow\ScannerAgent` y crea una tarea programada de inicio de sesion.

## Seguridad

Fase actual:

- Solo localhost.
- Sin credenciales persistentes.
- ContabFlow sube el archivo final a sus APIs seguras con la sesion del usuario.

Fase posterior:

- Token temporal generado por ContabFlow.
- Firma local del request.
- Lista permitida de origenes.
