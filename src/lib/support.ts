export const SUPPORT_MODULES = [
  { key: 'dashboard', label: 'Dashboard / Resumen' },
  { key: 'notificaciones', label: 'Notificaciones' },
  { key: 'plan-cuentas', label: 'Plan de Cuentas' },
  { key: 'libro-diario', label: 'Libro Diario' },
  { key: 'libro-mayor', label: 'Libro Mayor' },
  { key: 'asientos', label: 'Asientos contables' },
  { key: 'balance-comprobacion', label: 'Balance de Comprobacion' },
  { key: 'estados-financieros', label: 'Estados Financieros' },
  { key: 'clientes', label: 'Clientes' },
  { key: 'cuentas-por-cobrar', label: 'Cuentas por Cobrar' },
  { key: 'proveedores', label: 'Proveedores' },
  { key: 'compras', label: 'Compras' },
  { key: 'cuentas-por-pagar', label: 'Cuentas por Pagar' },
  { key: 'inventario', label: 'Inventario' },
  { key: 'produccion', label: 'Produccion' },
  { key: 'facturacion', label: 'Facturacion electronica' },
  { key: 'facturacion-fisica', label: 'POS Ventas / Facturacion fisica' },
  { key: 'notas-credito', label: 'Notas de Credito' },
  { key: 'notas-debito', label: 'Notas de Debito' },
  { key: 'tesoreria', label: 'Tesoreria' },
  { key: 'conciliacion', label: 'Conciliacion Bancaria' },
  { key: 'tributos-sri', label: 'Tributos SRI' },
  { key: 'scanner', label: 'Scanner local' },
  { key: 'billing', label: 'Planes, pagos y billing' },
  { key: 'seguridad', label: 'Seguridad y sesiones' },
  { key: 'configuracion', label: 'Configuracion general' },
  { key: 'otro', label: 'Otro modulo o proceso' },
] as const;

export const SUPPORT_STATUS = {
  open: 'Abierto',
  in_progress: 'En revision',
  resolved: 'Resuelto',
  closed: 'Cerrado',
} as const;

export type SupportStatus = keyof typeof SUPPORT_STATUS;

export function getSupportModuleLabel(key: unknown) {
  const normalized = String(key || '').trim();
  return SUPPORT_MODULES.find((module) => module.key === normalized)?.label || 'Otro modulo o proceso';
}

export function getSupportStatusLabel(status: unknown) {
  const normalized = String(status || 'open') as SupportStatus;
  return SUPPORT_STATUS[normalized] || SUPPORT_STATUS.open;
}

export function minutesBetween(start: Date, end = new Date()) {
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / 60000));
}
