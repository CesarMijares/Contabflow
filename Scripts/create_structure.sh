#!/bin/bash
# Script para crear la estructura de carpetas del proyecto ContabFlow en C:/contabflow

BASE_DIR="/c/contabflow" # Usar formato de ruta para Git Bash / WSL

echo "Creando estructura de carpetas en $BASE_DIR..."

# Crear carpetas de primer nivel
mkdir -p "$BASE_DIR/docs"
mkdir -p "$BASE_DIR/functions/src/data"
mkdir -p "$BASE_DIR/src/ai/flows"
mkdir -p "$BASE_DIR/src/app/(auth)/login"
mkdir -p "$BASE_DIR/src/app/(auth)/signup"
mkdir -p "$BASE_DIR/src/app/(onboarding)/company"

# Crear carpetas para las páginas autenticadas
declare -a authed_pages=("accounts" "asientos" "auditoria" "balance-comprobacion" "clientes/editar/[id]" "clientes/nuevo" "conciliacion" "configuracion-fiscal" "dashboard" "empresas" "estados-financieros" "facturacion" "facturacion-fisica" "inventario" "libro-diario/nuevo" "libro-mayor/[codigo]" "notas-credito" "periodos" "plan-de-cuentas/nuevo" "produccion" "proveedores/editar/[id]" "proveedores/nuevo" "reportes-detallados" "reports" "seguridad" "settings" "tesoreria" "transactions" "usuarios-roles")

for page in "${authed_pages[@]}"
do
  mkdir -p "$BASE_DIR/src/app/(authed)/$page"
done

# Crear carpetas de componentes y librerías
mkdir -p "$BASE_DIR/src/components/auth"
mkdir -p "$BASE_DIR/src/components/icons"
mkdir -p "$BASE_DIR/src/components/layout"
mkdir -p "$BASE_DIR/src/components/ui"
mkdir -p "$BASE_DIR/src/contexts"
mkdir -p "$BASE_DIR/src/firebase/firestore"
mkdir -p "$BASE_DIR/src/hooks"
mkdir -p "$BASE_DIR/src/lib"
mkdir -p "$BASE_DIR/src/services"

echo "✅ Estructura de carpetas de ContabFlow creada exitosamente en $BASE_DIR."
