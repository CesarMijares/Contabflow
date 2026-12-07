#!/usr/bin/env bash
# Configura los respaldos de Firestore de un proyecto de ContabFlow (sección 3 de la lista de lanzamiento).
#
# Tres capas, de la más fina a la más duradera:
#   1. PITR (recuperación a un minuto exacto) durante 7 días.
#   2. Respaldo administrado diario de Firestore, guardado 14 semanas.
#   3. Exportación diaria a Cloud Storage (copia fuera de la base), guardada RETENCION_EXPORT_DIAS días.
#
# Uso (en Cloud Shell, con una cuenta dueña del proyecto):
#   bash scripts/respaldos/configurar-respaldos.sh --proyecto staging-contabflow             # solo muestra el plan
#   bash scripts/respaldos/configurar-respaldos.sh --proyecto staging-contabflow --aplicar   # lo ejecuta
#
# Es idempotente: si algo ya existe, lo deja como está. Empieza por staging.
# Requiere facturación activa (plan Blaze): sin ella, Google no permite respaldos ni exportaciones.

set -euo pipefail

PROYECTO=""
APLICAR=0
RETENCION_EXPORT_DIAS="${RETENCION_EXPORT_DIAS:-90}"
RETENCION_BACKUP="${RETENCION_BACKUP:-14w}"
ACTIVAR_PITR="${ACTIVAR_PITR:-si}"
HORARIO="${HORARIO:-17 3 * * *}"          # 03:17 hora de Ecuador, fuera de horas de trabajo
ZONA="America/Guayaquil"
JOB="exportar-firestore-diario"
SA_NOMBRE="respaldos-firestore"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --proyecto) PROYECTO="${2:-}"; shift 2 ;;
    --aplicar) APLICAR=1; shift ;;
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) echo "Opción desconocida: $1" >&2; exit 2 ;;
  esac
done

if [[ -z "$PROYECTO" ]]; then
  echo "Falta --proyecto (por ejemplo staging-contabflow o ventafacil-i85em)." >&2
  exit 2
fi
if ! [[ "$RETENCION_EXPORT_DIAS" =~ ^[0-9]+$ ]]; then
  echo "RETENCION_EXPORT_DIAS debe ser un número de días." >&2
  exit 2
fi

BUCKET="gs://${PROYECTO}-respaldos-firestore"
SA_EMAIL="${SA_NOMBRE}@${PROYECTO}.iam.gserviceaccount.com"

paso() { printf '\n== %s\n' "$*"; }
# Ejecuta un comando que cambia algo; sin --aplicar solo lo muestra.
cambiar() {
  printf '  + %s\n' "$*"
  if [[ "$APLICAR" == 1 ]]; then "$@"; fi
}

if [[ "$APLICAR" == 1 ]]; then
  echo "Modo APLICAR en el proyecto $PROYECTO."
else
  echo "Modo REVISIÓN (no cambia nada). Agrega --aplicar para ejecutar."
fi

paso "1. Facturación activa (plan Blaze)"
FACTURACION="$(gcloud billing projects describe "$PROYECTO" --format='value(billingEnabled)' 2>/dev/null || true)"
if [[ "${FACTURACION,,}" != "true" ]]; then
  echo "  El proyecto $PROYECTO no tiene facturación activa. Los respaldos, la exportación y PITR la necesitan." >&2
  echo "  Actívala (plan Blaze) con alertas de gasto y vuelve a correr este script." >&2
  exit 1
fi
echo "  Facturación activa."

paso "2. APIs necesarias"
cambiar gcloud services enable firestore.googleapis.com cloudscheduler.googleapis.com storage.googleapis.com --project "$PROYECTO"

paso "3. Ubicación de la base"
UBICACION_DB="$(gcloud firestore databases describe --database='(default)' --project "$PROYECTO" --format='value(locationId)')"
case "$UBICACION_DB" in
  nam5) UBICACION_BUCKET="US"; REGION_SCHEDULER="us-central1" ;;
  eur3) UBICACION_BUCKET="EU"; REGION_SCHEDULER="europe-west1" ;;
  *)    UBICACION_BUCKET="$UBICACION_DB"; REGION_SCHEDULER="$UBICACION_DB" ;;
esac
echo "  Base en $UBICACION_DB → depósito en $UBICACION_BUCKET, programador en $REGION_SCHEDULER."

paso "4. Depósito $BUCKET (privado, sin acceso público, borra exportaciones de más de $RETENCION_EXPORT_DIAS días)"
if gcloud storage buckets describe "$BUCKET" --project "$PROYECTO" >/dev/null 2>&1; then
  echo "  Ya existe."
else
  cambiar gcloud storage buckets create "$BUCKET" --project "$PROYECTO" --location "$UBICACION_BUCKET" \
    --uniform-bucket-level-access --public-access-prevention --soft-delete-duration=7d
fi
REGLAS="$(mktemp)"
trap 'rm -f "$REGLAS"' EXIT
printf '{"rule":[{"action":{"type":"Delete"},"condition":{"age":%s}}]}\n' "$RETENCION_EXPORT_DIAS" > "$REGLAS"
cambiar gcloud storage buckets update "$BUCKET" --project "$PROYECTO" --lifecycle-file="$REGLAS"

paso "5. Cuenta de servicio $SA_EMAIL (solo puede exportar e importar Firestore)"
if gcloud iam service-accounts describe "$SA_EMAIL" --project "$PROYECTO" >/dev/null 2>&1; then
  echo "  Ya existe."
else
  cambiar gcloud iam service-accounts create "$SA_NOMBRE" --project "$PROYECTO" \
    --display-name "Respaldos de Firestore (exportación diaria)"
fi
cambiar gcloud projects add-iam-policy-binding "$PROYECTO" \
  --member "serviceAccount:$SA_EMAIL" --role roles/datastore.importExportAdmin --condition=None --quiet

paso "6. Agente de Firestore con permiso de escritura en el depósito"
NUMERO="$(gcloud projects describe "$PROYECTO" --format='value(projectNumber)')"
AGENTE="service-${NUMERO}@gcp-sa-firestore.iam.gserviceaccount.com"
if [[ "$APLICAR" == 1 ]]; then
  # Mismo proyecto: suele tener acceso por defecto. Se otorga explícito por si el depósito no hereda permisos.
  gcloud storage buckets add-iam-policy-binding "$BUCKET" --member "serviceAccount:$AGENTE" \
    --role roles/storage.objectAdmin --project "$PROYECTO" >/dev/null \
    && echo "  + permiso otorgado a $AGENTE" \
    || echo "  ! No se pudo otorgar a $AGENTE (se crea con la primera exportación). Si la exportación falla por permisos, vuelve a correr el script."
else
  printf '  + gcloud storage buckets add-iam-policy-binding %s --member serviceAccount:%s --role roles/storage.objectAdmin\n' "$BUCKET" "$AGENTE"
fi

paso "7. Exportación diaria a Cloud Storage ($HORARIO, $ZONA)"
URI="https://firestore.googleapis.com/v1/projects/${PROYECTO}/databases/(default):exportDocuments"
# Sin carpeta en outputUriPrefix, Firestore crea una carpeta nueva con la fecha en cada exportación.
CUERPO="{\"outputUriPrefix\":\"${BUCKET}\"}"
if gcloud scheduler jobs describe "$JOB" --location "$REGION_SCHEDULER" --project "$PROYECTO" >/dev/null 2>&1; then
  ACCION="update"; OPCION_CABECERAS="--update-headers"   # update no acepta --headers
else
  ACCION="create"; OPCION_CABECERAS="--headers"
fi
cambiar gcloud scheduler jobs "$ACCION" http "$JOB" --project "$PROYECTO" --location "$REGION_SCHEDULER" \
  --schedule "$HORARIO" --time-zone "$ZONA" --http-method POST --uri "$URI" \
  --message-body "$CUERPO" "$OPCION_CABECERAS" "Content-Type=application/json" \
  --oauth-service-account-email "$SA_EMAIL" --oauth-token-scope "https://www.googleapis.com/auth/cloud-platform" \
  --attempt-deadline 300s --description "Exportación diaria de Firestore a $BUCKET"

paso "8. Respaldo administrado diario (retención $RETENCION_BACKUP)"
if gcloud firestore backups schedules list --database='(default)' --project "$PROYECTO" --format=json 2>/dev/null | grep -q '"dailyRecurrence"'; then
  echo "  Ya hay un respaldo diario programado."
else
  cambiar gcloud firestore backups schedules create --database='(default)' --project "$PROYECTO" \
    --recurrence=daily --retention="$RETENCION_BACKUP"
fi

paso "9. Recuperación a un minuto exacto (PITR, 7 días)"
if [[ "$ACTIVAR_PITR" == "si" ]]; then
  cambiar gcloud firestore databases update --database='(default)' --project "$PROYECTO" --enable-pitr
else
  echo "  Omitido (ACTIVAR_PITR=$ACTIVAR_PITR)."
fi

paso "10. Primera exportación"
cambiar gcloud scheduler jobs run "$JOB" --location "$REGION_SCHEDULER" --project "$PROYECTO"

cat <<FIN

Listo. Para comprobar:
  gcloud firestore operations list --project $PROYECTO --limit 3          # la exportación debe terminar en SUCCESSFUL
  gcloud storage ls $BUCKET                                                # una carpeta por día
  gcloud firestore backups list --project $PROYECTO                        # aparece al día siguiente
  gcloud firestore databases describe --database='(default)' --project $PROYECTO --format='value(pointInTimeRecoveryEnablement)'
La prueba de restauración está en docs/infra/respaldos-firestore.md.
FIN
