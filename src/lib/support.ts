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
  { key: 'retenciones', label: 'Retenciones' },
  { key: 'guias-remision', label: 'Guias de remision' },
  { key: 'liquidaciones-compra', label: 'Liquidaciones de compra' },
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

export const SUPPORT_PRIORITIES = {
  low: {
    label: 'Baja',
    description: 'Consulta operativa sin bloqueo.',
    responseMinutes: 24 * 60,
    resolutionMinutes: 5 * 24 * 60,
  },
  normal: {
    label: 'Normal',
    description: 'Falla que permite seguir operando con alternativa.',
    responseMinutes: 8 * 60,
    resolutionMinutes: 3 * 24 * 60,
  },
  high: {
    label: 'Alta',
    description: 'Proceso importante bloqueado o resultado contable inconsistente.',
    responseMinutes: 4 * 60,
    resolutionMinutes: 24 * 60,
  },
  critical: {
    label: 'Critica',
    description: 'Sistema bloqueado, perdida de acceso o riesgo operativo inmediato.',
    responseMinutes: 60,
    resolutionMinutes: 8 * 60,
  },
} as const;

export type SupportStatus = keyof typeof SUPPORT_STATUS;
export type SupportPriority = keyof typeof SUPPORT_PRIORITIES;

export function getSupportModuleLabel(key: unknown) {
  const normalized = String(key || '').trim();
  return SUPPORT_MODULES.find((module) => module.key === normalized)?.label || 'Otro modulo o proceso';
}

export function getSupportStatusLabel(status: unknown) {
  const normalized = String(status || 'open') as SupportStatus;
  return SUPPORT_STATUS[normalized] || SUPPORT_STATUS.open;
}

export function normalizeSupportPriority(priority: unknown): SupportPriority {
  const normalized = String(priority || 'normal').trim().toLowerCase();
  if (normalized in SUPPORT_PRIORITIES) return normalized as SupportPriority;
  return 'normal';
}

export function getSupportPriorityLabel(priority: unknown) {
  return SUPPORT_PRIORITIES[normalizeSupportPriority(priority)].label;
}

export function getSupportSla(priority: unknown) {
  return SUPPORT_PRIORITIES[normalizeSupportPriority(priority)];
}

export function addMinutes(date: Date, minutes: number) {
  return new Date(date.getTime() + minutes * 60000);
}

export function minutesBetween(start: Date, end = new Date()) {
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / 60000));
}

export function minutesUntil(date: Date, now = new Date()) {
  return Math.floor((date.getTime() - now.getTime()) / 60000);
}

export function getSlaState(dueAt?: string | null, completedAt?: string | null) {
  if (!dueAt) return { state: 'unknown', label: 'SLA sin fecha', remainingMinutes: null as number | null };

  const dueDate = new Date(dueAt);
  if (Number.isNaN(dueDate.getTime())) {
    return { state: 'unknown', label: 'SLA sin fecha', remainingMinutes: null as number | null };
  }

  if (completedAt) {
    const completedDate = new Date(completedAt);
    const completedInTime = !Number.isNaN(completedDate.getTime()) && completedDate.getTime() <= dueDate.getTime();
    return {
      state: completedInTime ? 'met' : 'missed',
      label: completedInTime ? 'SLA cumplido' : 'SLA vencido',
      remainingMinutes: null,
    };
  }

  const remainingMinutes = minutesUntil(dueDate);
  if (remainingMinutes < 0) {
    return { state: 'overdue', label: 'SLA vencido', remainingMinutes };
  }
  if (remainingMinutes <= 60) {
    return { state: 'at_risk', label: 'SLA por vencer', remainingMinutes };
  }
  return { state: 'on_track', label: 'SLA en tiempo', remainingMinutes };
}

export function formatSlaRemaining(minutes: number | null) {
  if (minutes === null) return '';
  const absolute = Math.abs(minutes);
  const hours = Math.floor(absolute / 60);
  const mins = absolute % 60;
  const value = hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
  return minutes < 0 ? `hace ${value}` : `faltan ${value}`;
}
