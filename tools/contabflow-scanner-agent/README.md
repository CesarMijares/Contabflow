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

## Configuracion

Variables opcionales:

- `CONTABFLOW_SCANNER_URL`: URL local del agente. Por defecto `http://127.0.0.1:4567`.
- `CONTABFLOW_ALLOWED_ORIGINS`: lista separada por comas. Por defecto `http://localhost:3000,http://127.0.0.1:3000`.

## Seguridad

Esta fase solo escucha en `127.0.0.1` y limita CORS a los origenes configurados. El archivo escaneado se devuelve al navegador y ContabFlow lo sube a sus APIs seguras con la sesion activa del usuario.

La siguiente fase debe agregar token temporal emitido por ContabFlow para evitar que otra pagina local invoque el agente.
