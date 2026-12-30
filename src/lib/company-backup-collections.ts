/**
 * Colecciones de una empresa (companies/{id}/…) que entran en el respaldo descargable que
 * el cliente genera y restaura desde Configuración.
 *
 * Toda subcolección nueva de empresa debe agregarse aquí o en EXCLUIDAS_DEL_RESPALDO con su
 * motivo: la prueba tests/company-backup-collections.test.ts falla si aparece una sin clasificar.
 */
export const BACKUP_COLLECTIONS = [
  'chart_of_accounts',
  'journal_entries',
  'journal_lines',
  'accounting_templates',
  'centros_costo',
  'cuentas_dinero',
  'accounting_recurring_entries',
  'closed_periods',
  'activos_fijos',
  'depreciaciones',
  'clientes',
  'proveedores',
  'productos',
  'product_categories',
  'compras',
  'purchase_price_history',
  'payments_payable',
  'payments_receivable',
  'conciliaciones',
  'facturas',
  'notasCredito',
  'notasDebito',
  'retenciones',
  'guiasRemision',
  'liquidacionesCompra',
  'production_orders',
  'config',
  'sri_forms',
  'conciliaciones_tributarias',
  'empleados',
  'roles_pago',
  'nomina_pagos',
  'declaraciones_103',
  'comprobantes_recibidos',
  'notifications',
  'kardex_movimientos',
  'ajustes_inventario',
  'ruta_carga_dia',
] as const;

export type BackupCollection = (typeof BACKUP_COLLECTIONS)[number];

/** Subcolecciones de empresa que NO se restauran desde el archivo del cliente, y por qué. */
export const EXCLUIDAS_DEL_RESPALDO: Record<string, string> = {
  auditoria: 'Es la bitácora de acciones: restaurarla desde un archivo editable permitiría alterar el historial.',
  users: 'Miembros y roles de la empresa: restaurarlos desde un archivo permitiría darse permisos.',
  counters:
    'Contadores de numeración: volver a un valor anterior repetiría números internos. Se recalculan desde los documentos existentes.',
};
