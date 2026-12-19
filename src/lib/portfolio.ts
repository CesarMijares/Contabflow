/**
 * Vista para estudios contables (ítem 52, prototipo p52). Cálculo puro: resume el estado de
 * cada empresa de la cartera a partir de señales ya leídas.
 *
 * «IVA generado» y «103 declarado» reflejan lo registrado en ContabFlow, no lo que consta en
 * el SRI: la pantalla lo advierte.
 */
import { MESES, obligaciones, proximosVencimientos, type Deadline, type TaxProfile } from '@/lib/tax-calendar';

export type Tone = 'ok' | 'warn' | 'bad' | 'mut' | 'info';
export type Status = { tone: Tone; label: string };

export type CompanySignals = {
  id: string;
  nombre: string;
  rol: string;
  perfil: TaxProfile;
  plan: string;
  planDias: number | null; // días que faltan; negativo = vencido; null = sin fecha
  /** Si el plan está vencido no se leen datos de la empresa. */
  datos: {
    periodo: string; // AAAA-MM del mes anterior
    ivaGenerado: boolean;
    f103: 'por_declarar' | 'declarado' | 'pagado' | null;
    empleados: number;
    rolMes: 'aprobado' | 'borrador' | null;
    facturasSinAutorizar: number;
    retencionesRechazadas: number;
    recibidosPorImportar: number;
    firmaVence: string | null; // AAAA-MM-DD
  } | null;
};

export type PortfolioRow = {
  id: string;
  nombre: string;
  ruc: string;
  rol: string;
  proximo: Deadline | null;
  iva: Status;
  retenciones: Status;
  nomina: Status;
  pendientes: string[];
  firma: Status;
  plan: Status;
  alertas: number;
};

const ROL: Record<string, string> = { owner: 'Dueño', admin: 'Administrador', accountant: 'Contador', contador: 'Contador' };
const PLAN: Record<string, string> = { trial: 'Prueba', basic: 'Básico', pro: 'Pro', enterprise: 'Empresarial' };

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
const fechaCorta = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MESES[m - 1]?.slice(0, 3)} ${y}`;
};

export function buildRow(c: CompanySignals, hoy: string, deadlines?: Deadline[]): PortfolioRow {
  const kinds = obligaciones(c.perfil);
  const vencimientos = deadlines ?? proximosVencimientos(c.perfil, { hoy: new Date(`${hoy}T12:00:00-05:00`), horizonteDias: 60 });
  const proximo = vencimientos[0] ?? null;
  const planNombre = PLAN[c.plan] ?? c.plan;
  const plan: Status =
    c.planDias === null
      ? { tone: 'ok', label: planNombre }
      : c.planDias < 0
        ? { tone: 'bad', label: `${planNombre} · vencido` }
        : c.planDias <= 7
          ? { tone: 'warn', label: `${planNombre} · ${c.planDias === 0 ? 'vence hoy' : `${c.planDias} días`}` }
          : { tone: 'ok', label: planNombre };

  const base = { id: c.id, nombre: c.nombre, ruc: c.perfil.ruc, rol: ROL[c.rol] ?? c.rol, proximo, plan };
  if (!c.datos) {
    const sin: Status = { tone: 'mut', label: '—' };
    return { ...base, iva: sin, retenciones: sin, nomina: sin, firma: sin, pendientes: ['Plan vencido: renueva para ver sus datos'], alertas: 1 };
  }
  const d = c.datos;
  const mes = MESES[Number(d.periodo.slice(5, 7)) - 1]?.slice(0, 3) ?? d.periodo;

  let iva: Status;
  if (kinds.includes('iva_semestral')) iva = { tone: 'mut', label: 'Semestral' };
  else if (!kinds.includes('iva_mensual')) iva = { tone: 'mut', label: 'No aplica' };
  else iva = d.ivaGenerado ? { tone: 'ok', label: 'Generado' } : { tone: 'warn', label: 'Pendiente' };

  let retenciones: Status;
  if (!kinds.includes('retenciones')) retenciones = { tone: 'mut', label: 'No aplica' };
  else if (d.f103 === 'pagado') retenciones = { tone: 'ok', label: 'Pagado' };
  else if (d.f103 === 'declarado') retenciones = { tone: 'info', label: 'Declarado' };
  else retenciones = { tone: 'warn', label: 'Pendiente' };

  // Si el vencimiento del período ya está a 2 días o menos y sigue pendiente, sube a rojo.
  const urgente = proximo && daysBetween(hoy, proximo.vence) <= 2;
  if (urgente && iva.tone === 'warn' && proximo!.kind === 'iva_mensual') iva = { tone: 'bad', label: daysBetween(hoy, proximo!.vence) <= 0 ? 'Vence hoy' : 'Vence pronto' };
  if (urgente && retenciones.tone === 'warn' && vencimientos.some((v) => v.kind === 'retenciones' && v.vence === proximo!.vence)) {
    retenciones = { tone: 'bad', label: daysBetween(hoy, proximo!.vence) <= 0 ? 'Vence hoy' : 'Vence pronto' };
  }

  const nomina: Status =
    d.empleados === 0
      ? { tone: 'mut', label: 'Sin empleados' }
      : d.rolMes === 'aprobado'
        ? { tone: 'ok', label: `Rol ${mes} aprobado` }
        : { tone: 'warn', label: `Rol ${mes} sin aprobar` };

  let firma: Status;
  if (!d.firmaVence) firma = { tone: 'warn', label: 'Sin firma verificada' };
  else {
    const dias = daysBetween(hoy, d.firmaVence);
    firma = dias < 0 ? { tone: 'bad', label: 'Firma vencida' } : dias <= 30 ? { tone: 'warn', label: `Firma vence ${fechaCorta(d.firmaVence)}` } : { tone: 'ok', label: `Firma hasta ${fechaCorta(d.firmaVence)}` };
  }

  const pendientes: string[] = [];
  if (d.facturasSinAutorizar) pendientes.push(`${d.facturasSinAutorizar} ${d.facturasSinAutorizar === 1 ? 'factura' : 'facturas'} sin autorizar`);
  if (d.retencionesRechazadas) pendientes.push(`${d.retencionesRechazadas} ${d.retencionesRechazadas === 1 ? 'retención rechazada' : 'retenciones rechazadas'} por el SRI`);
  if (d.recibidosPorImportar) pendientes.push(`${d.recibidosPorImportar} ${d.recibidosPorImportar === 1 ? 'compra' : 'compras'} del SRI por importar`);
  if (nomina.tone === 'warn') pendientes.push(`Rol de ${MESES[Number(d.periodo.slice(5, 7)) - 1]} en borrador o sin crear`);

  const alertas = pendientes.length + [iva, retenciones, firma, plan].filter((s) => s.tone === 'bad' || s.tone === 'warn').length;
  return { ...base, iva, retenciones, nomina, firma, pendientes, alertas };
}

export type AgendaItem = { fecha: string; empresaId: string; empresa: string; titulo: string; diasRestantes: number };

/** Vencimientos de toda la cartera en los próximos días, por fecha. */
export function buildAgenda(perfiles: Array<{ id: string; nombre: string; perfil: TaxProfile }>, hoy: string, dias = 30): AgendaItem[] {
  const out: AgendaItem[] = [];
  for (const p of perfiles) {
    for (const v of proximosVencimientos(p.perfil, { hoy: new Date(`${hoy}T12:00:00-05:00`), horizonteDias: dias })) {
      out.push({ fecha: v.vence, empresaId: p.id, empresa: p.nombre, titulo: v.titulo, diasRestantes: v.diasRestantes });
    }
  }
  return out.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.empresa.localeCompare(b.empresa, 'es'));
}

/** Mes anterior al de hoy (AAAA-MM): el período que se declara este mes. */
export function previousPeriod(hoy: string) {
  const [y, m] = hoy.split('-').map(Number);
  const total = y * 12 + (m - 1) - 1;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}
