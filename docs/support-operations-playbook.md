# Playbook de soporte operativo

Este documento define como responder problemas comunes sin depender del dominio final.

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
