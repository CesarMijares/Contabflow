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

/**
 * Plazos en minutos HÁBILES (L-V 8:30-17:30, sin feriados; ver src/lib/support-hours.ts).
 * Un día hábil = 540 minutos.
 */
export const SUPPORT_PRIORITIES = {
  low: {
    label: 'Baja',
    description: 'Consulta o sugerencia.',
    responseMinutes: 2 * 540,
    resolutionMinutes: 5 * 540,
  },
  normal: {
    label: 'Normal',
    description: 'Hay una forma de seguir trabajando.',
    responseMinutes: 540,
    resolutionMinutes: 3 * 540,
  },
  high: {
    label: 'Alta',
    description: 'Un proceso importante no funciona o hay un plazo encima.',
    responseMinutes: 4 * 60,
    resolutionMinutes: 2 * 540,
  },
  critical: {
    label: 'Crítica',
    description: 'No puedo facturar ni entrar al sistema.',
    responseMinutes: 60,
    resolutionMinutes: 540,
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


// ---------------------------------------------------------------------------------------------
// Canal de soporte (ítem 55)

export type ImpactAnswers = {
  /** ¿Puedes seguir trabajando? */
  bloqueo: 'normal' | 'alternativa' | 'bloqueado';
  /** ¿Afecta a una declaración o factura con plazo hoy o mañana? */
  plazo: boolean;
  /** ¿Afecta a todos los usuarios de la empresa? */
  todos: boolean;
};

export function parseImpactAnswers(value: unknown): ImpactAnswers | null {
  const v = (value ?? {}) as Record<string, unknown>;
  const bloqueo = String(v.bloqueo ?? '');
  if (!['normal', 'alternativa', 'bloqueado'].includes(bloqueo)) return null;
  return { bloqueo: bloqueo as ImpactAnswers['bloqueo'], plazo: v.plazo === true, todos: v.todos === true };
}

/**
 * Prioridad propuesta por las tres preguntas del cliente. Soporte la confirma o la cambia.
 * - Bloqueado y (con plazo o todos afectados) → Crítica; bloqueado solo → Alta.
 * - Con alternativa: con plazo → Alta; si no → Normal.
 * - Sin bloqueo → Baja (Normal si hay un plazo encima).
 */
export function proposePriority(a: ImpactAnswers): SupportPriority {
  if (a.bloqueo === 'bloqueado') return a.plazo || a.todos ? 'critical' : 'high';
  if (a.bloqueo === 'alternativa') return a.plazo ? 'high' : 'normal';
  return a.plazo ? 'normal' : 'low';
}

export const SUPPORT_CHANNELS = { app: 'App', whatsapp: 'WhatsApp', email: 'Correo', phone: 'Llamada' } as const;
export type SupportChannel = keyof typeof SUPPORT_CHANNELS;

export const formatTicketNumber = (n: number) => `SOP-${String(n).padStart(4, '0')}`;

/** Correo y WhatsApp públicos de soporte (variables públicas; se cambian sin tocar el código). */
export function supportContact(env: Record<string, string | undefined> = {
  NEXT_PUBLIC_SUPPORT_EMAIL: process.env.NEXT_PUBLIC_SUPPORT_EMAIL,
  NEXT_PUBLIC_SUPPORT_WHATSAPP: process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP,
}) {
  const email = String(env.NEXT_PUBLIC_SUPPORT_EMAIL || 'soporte@iatalenthub.com').trim();
  const whatsapp = String(env.NEXT_PUBLIC_SUPPORT_WHATSAPP || '').replace(/\D/g, '');
  return { email, whatsapp: whatsapp.length >= 10 ? whatsapp : '' };
}

/** Enlace de WhatsApp con el mensaje ya escrito (sin API de Meta: abre el chat). */
export function whatsappLink(number: string, message: string) {
  if (!number) return '';
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}

export function whatsappMessage(info: { empresa?: string; ruc?: string; modulo?: string }) {
  const partes = ['Hola, necesito ayuda con ContabFlow.'];
  if (info.empresa) partes.push(`Empresa: ${info.empresa}${info.ruc ? ` (RUC ${info.ruc})` : ''}.`);
  if (info.modulo) partes.push(`Módulo: ${info.modulo}.`);
  partes.push('Mi consulta:');
  return partes.join(' ');
}
