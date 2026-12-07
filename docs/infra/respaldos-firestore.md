# Respaldos y recuperación de Firestore

Sección 3 de la lista de lanzamiento. Cubre los tres puntos:

1. Exportación diaria programada de Firestore a Cloud Storage.
2. Prueba de una restauración completa.
3. Cuántas horas de datos se pueden perder como máximo (RPO) y cuánto se tarda en volver a funcionar (RTO).

> **Requisito previo:** facturación activa (plan Blaze) en el proyecto. Sin ella, Google no permite respaldos, exportaciones ni PITR. En producción depende del ítem de infraestructura "Firebase en plan Blaze con alertas de gasto". Empieza siempre por **staging** (`staging-contabflow`).

## Las tres capas

| Capa | Qué protege | Cuánto se guarda | Dónde | Cómo se restaura |
| --- | --- | --- | --- | --- |
| **PITR** (recuperación a un minuto exacto) | Un borrado o una escritura errónea detectados en la semana | 7 días, una versión por minuto | Dentro de Firestore | Clonar la base a un minuto exacto → base nueva |
| **Respaldo administrado diario** | Daño detectado tarde | 14 semanas (máximo de Google) | Dentro de Firestore (sobrevive al borrado de la base) | Restaurar un respaldo → base nueva |
| **Exportación diaria a Cloud Storage** | Pérdida del proyecto o de la base; copia portable | 90 días (`RETENCION_EXPORT_DIAS`) | Depósito `gs://PROYECTO-respaldos-firestore` | Importar en una base nueva o en otro proyecto (staging) |

El respaldo que cada cliente descarga desde **Configuración → Backups** sigue existiendo. Es por empresa y lo controla el cliente; no reemplaza a estas capas.

## 1. Configuración (una sola vez por proyecto)

En [Cloud Shell](https://shell.cloud.google.com), con una cuenta dueña del proyecto y el repositorio clonado:

```bash
# Revisa el plan: no cambia nada
bash scripts/respaldos/configurar-respaldos.sh --proyecto staging-contabflow

# Lo aplica
bash scripts/respaldos/configurar-respaldos.sh --proyecto staging-contabflow --aplicar
```

Qué hace, en orden:

- comprueba la facturación;
- activa las APIs;
- crea el depósito privado, con la regla de borrado a los 90 días;
- crea la cuenta de servicio `respaldos-firestore`, que **solo** puede exportar e importar Firestore (no lee la base, no tiene llave descargable);
- programa la exportación diaria a las 03:17 (hora de Ecuador) con Cloud Scheduler;
- crea el respaldo administrado diario;
- activa PITR;
- lanza la primera exportación.

Es idempotente: se puede volver a correr.

Opciones por variable de entorno: `RETENCION_EXPORT_DIAS=90`, `RETENCION_BACKUP=14w`, `ACTIVAR_PITR=si`, `HORARIO="17 3 * * *"`.

Comprobar al día siguiente:

```bash
gcloud firestore operations list --project staging-contabflow --limit 3     # exportación SUCCESSFUL
gcloud storage ls gs://staging-contabflow-respaldos-firestore               # una carpeta por día
gcloud firestore backups list --project staging-contabflow --location UBICACION  # respaldo del día (la ubicación la imprime el script en el paso 3)
```

La app no tiene credenciales para exportar: la exportación la dispara Google con la cuenta `respaldos-firestore`. Si las credenciales de la app se filtraran, no servirían para borrar los respaldos.

## 2. Prueba de restauración completa

Se hace en **staging**, al menos una vez antes del lanzamiento y después cada tres meses. Google siempre restaura en una **base nueva**; la original no se toca.

### 2.1 Restaurar el respaldo administrado del día

```bash
P=staging-contabflow
U=$(gcloud firestore databases describe --database='(default)' --project $P --format='value(locationId)')
gcloud firestore backups list --project $P --location $U        # copia el nombre del más reciente
gcloud firestore databases restore --project $P \
  --source-backup=projects/$P/locations/$U/backups/ID_DEL_RESPALDO \
  --destination-database=restauracion-prueba
gcloud firestore operations list --project $P --database=restauracion-prueba   # espera a que termine
```

### 2.2 Comparar la copia con la original

```bash
npm ci
npx tsx scripts/respaldos/comparar-bases.ts --proyecto $P --origen "(default)" --copia restauracion-prueba
```

Cuenta los documentos de cada colección, y de cada subcolección por empresa y por usuario, en las dos bases. Sale con error si difieren. Si staging recibió escrituras después del respaldo, esas colecciones mostrarán diferencias esperables (anótalas).

### 2.3 Probar la app contra la copia

1. En Vercel, entorno **Preview**, agrega `FIRESTORE_DATABASE_ID=restauracion-prueba` y vuelve a desplegar staging.
2. Entra con un usuario de prueba y revisa:
   - el plan de cuentas;
   - una factura autorizada y su RIDE;
   - un asiento;
   - el formulario 104 del mes.
3. Quita la variable y vuelve a desplegar.

### 2.4 Limpiar

```bash
gcloud firestore databases delete --database=restauracion-prueba --project $P
```

### 2.5 Las otras dos vías (una vez cada una)

- **PITR:** clona la base a un minuto exacto con `gcloud firestore databases clone --source-database=projects/$P/databases/(default) --snapshot-time=2026-12-05T14:00:00Z --destination-database=restauracion-pitr`, y compara como en 2.2.
- **Exportación:** crea `gcloud firestore databases create --database=restauracion-export --location=$U --project $P`, importa con `gcloud firestore import gs://$P-respaldos-firestore/CARPETA_DEL_DIA --database=restauracion-export --project $P`, y compara como en 2.2.

### Registro de evidencia

| Prueba | Fecha | Quién | Respaldo usado | Duración restauración | Diferencias | Resultado |
| --- | --- | --- | --- | --- | --- | --- |
| Restauración de respaldo administrado (staging) |  |  |  |  |  |  |
| App contra la copia (staging) |  |  |  |  |  |  |
| Clon PITR (staging) |  |  |  |  |  |  |
| Importación de exportación (staging) |  |  |  |  |  |  |

## 3. Objetivos de recuperación (propuesta a aprobar)

| Situación | Pérdida máxima de datos (RPO) | Tiempo para volver a funcionar (RTO) | Con qué |
| --- | --- | --- | --- |
| Borrado o escritura errónea detectado en menos de 7 días | 1 minuto antes del incidente | 4 horas | Clon PITR + `FIRESTORE_DATABASE_ID` |
| Daño detectado entre 7 días y 14 semanas después | 24 horas (último respaldo diario sano) | 4 horas | Respaldo administrado |
| Pérdida de la base o del proyecto | 24 horas (última exportación) | 8 horas | Importar la exportación en una base o proyecto nuevo |

Las 4 horas suponen: detectar y decidir (1 h), restaurar (minutos con el volumen actual; la prueba 2.1 da el dato real), cambiar la variable y desplegar (15 min), y verificar (1 h).

**Riesgo de usar la copia:** lo escrito en la base dañada después del momento restaurado no está en la copia. Antes de cambiar, exporta la base dañada para poder recuperar a mano esos registros (por ejemplo, facturas autorizadas por el SRI en ese intervalo).

### Volver a funcionar en producción (resumen)

1. Congela escrituras: avisa a los clientes y pausa la cola del SRI (desactiva el job de GitHub y el cron de Vercel).
2. Exporta la base dañada (evidencia y datos posteriores al incidente).
3. Restaura (PITR, respaldo o exportación) en una base nueva `restauracion-AAAAMMDD`.
4. Compara con `comparar-bases.ts` y revisa a mano las facturas emitidas en el intervalo perdido.
5. En Vercel, entorno **Production**, agrega `FIRESTORE_DATABASE_ID=restauracion-AAAAMMDD` y vuelve a desplegar.
6. Reactiva la cola del SRI y avisa a los clientes.
7. Corre `configurar-respaldos.sh` contra la base nueva. El script hoy apunta a `(default)`: ajústalo antes de correrlo.

## Costos

- **PITR:** cobra el almacenamiento de las versiones (aprox. el tamaño de la base).
- **Respaldos administrados:** cobran almacenamiento y la restauración según el tamaño.
- **Exportación:** cobra lecturas (un documento por documento exportado) y el almacenamiento del depósito.

Con el volumen actual son centavos al mes, pero activa las alertas de gasto del plan Blaze antes de configurarlo.
