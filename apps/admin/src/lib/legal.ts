/** Lógica pura del módulo Legal: plantilla versionada, estados, evidencia y tokens. */
import { createHash } from 'node:crypto';
import { clean, planLabel, type CompanyRow } from './fase1';
import { PLAN_PRICES, money } from './fase2';

export const TEMPLATE_VERSION = 'contrato-servicios-v1';
export const CONTRACT_STATUS = {
  sin_contrato: 'Sin contrato', draft: 'Borrador', sent: 'Enviado', accepted: 'Aceptado',
  por_vencer: 'Por vencer (30 días)', vencido: 'Vencido', void: 'Anulado',
} as const;
export type ContractStatus = keyof typeof CONTRACT_STATUS;
export const contractStatusLabel = (v: unknown) => CONTRACT_STATUS[(clean(v) as ContractStatus)] || clean(v) || '—';

export type Acceptance = {
  name: string; email: string; channel: string; acceptedAt: string | null;
  ip: string | null; userAgent: string | null; recordedByEmail: string;
} | null;

export type LegalDoc = {
  id: string; companyId: string; companyName: string; kind: 'contract' | 'addendum';
  parentContractId: string; title: string; reason: string; status: string;
  plan: string; price: number | null; templateVersion: string; text: string; hash: string;
  startsAt: string | null; endsAt: string | null; sentAt: string | null; sentTo: string;
  emailStatus: string; createdAt: string | null; updatedAt: string | null;
  createdByEmail: string; acceptance: Acceptance;
};

export const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
export const hashToken = (token: string) => sha256(`legal-accept:${token}`);
export const TOKEN_TTL_DAYS = 14;
export const tokenExpired = (expiresAt: string | null, now = new Date()) =>
  !expiresAt || new Date(expiresAt).getTime() <= now.getTime();

const DAY = 86400000;
export function contractWindow(company: Pick<CompanyRow, 'plan' | 'planExpiresAt'>, now = new Date()) {
  const planExp = company.planExpiresAt ? new Date(company.planExpiresAt) : null;
  const ends = planExp && planExp.getTime() > now.getTime()
    ? planExp
    : new Date(now.getTime() + (company.plan === 'trial' ? 14 : 30) * DAY);
  return { startsAt: now, endsAt: ends };
}

const fmtDay = (d: Date) => new Intl.DateTimeFormat('es-EC', { timeZone: 'America/Guayaquil', day: '2-digit', month: 'long', year: 'numeric' }).format(d);

/** Plantilla v1 en español. El snapshot guardado es el texto exacto aceptado. */
export function renderContract(input: {
  company: Pick<CompanyRow, 'name' | 'legalName' | 'ruc' | 'plan' | 'ownerEmail'>;
  startsAt: Date; endsAt: Date;
}): string {
  const c = input.company;
  const price = PLAN_PRICES[c.plan] ?? 0;
  const cliente = c.legalName || c.name;
  return [
    'CONTRATO DE PRESTACIÓN DE SERVICIOS — CONTABFLOW',
    `Plantilla: ${TEMPLATE_VERSION}`,
    '',
    '1. PARTES',
    `Proveedor: César Enrique Mijares Guevara, titular de la marca comercial iatalenthub, proveedor de la plataforma ContabFlow (en adelante, «ContabFlow»).`,
    `Cliente: ${cliente}${c.ruc ? `, RUC ${c.ruc}` : ''}${c.name && c.name !== cliente ? ` (${c.name})` : ''}${c.ownerEmail ? `, correo de contacto ${c.ownerEmail}` : ''} (en adelante, «el Cliente»).`,
    '',
    '2. OBJETO',
    'ContabFlow pone a disposición del Cliente su plataforma SaaS de contabilidad y tributación para empresas en Ecuador, en el plan contratado, con acceso en línea para los usuarios autorizados de su empresa.',
    '',
    '3. PLAN Y PRECIO',
    `Plan contratado: ${planLabel(c.plan)}${price > 0 ? `, USD ${money(price).slice(1)} mensuales` : ', sin cobro durante el período de prueba'}. Los precios no incluyen impuestos que correspondan según la normativa vigente. Los cambios de plan se registran en la plataforma y pueden formalizarse mediante adenda a este contrato.`,
    '',
    '4. VIGENCIA Y RENOVACIÓN',
    `Este contrato rige desde el ${fmtDay(input.startsAt)} hasta el ${fmtDay(input.endsAt)}. Se renueva por períodos sucesivos mientras el Cliente mantenga activa su suscripción y pague el plan contratado; cualquiera de las partes puede darlo por terminado al vencimiento del período pagado, sin perjuicio de las obligaciones ya devengadas.`,
    '',
    '5. OBLIGACIONES DEL CLIENTE',
    'El Cliente es responsable de la veracidad de la información que ingresa, de custodiar las credenciales de sus usuarios y su firma electrónica, y de revisar sus declaraciones y comprobantes antes de presentarlos ante el SRI. ContabFlow es una herramienta de apoyo: no sustituye el criterio del contador ni del representante legal del Cliente.',
    '',
    '6. SOPORTE',
    'El soporte se atiende por los canales publicados en la plataforma (soporte@iatalenthub.com y el módulo de soporte), en horario laboral de Ecuador, con los tiempos de respuesta publicados.',
    '',
    '7. ANEXO DE TRATAMIENTO DE DATOS (LOPDP)',
    'ContabFlow trata los datos personales del Cliente y de sus usuarios únicamente para prestar el servicio, con medidas de seguridad razonables y acceso restringido por roles. El Cliente es responsable de contar con la base legal para los datos de terceros que cargue en la plataforma. Los titulares pueden ejercer sus derechos de acceso, rectificación, eliminación y demás previstos en la Ley Orgánica de Protección de Datos Personales del Ecuador escribiendo a soporte@iatalenthub.com. Al terminar el contrato, el Cliente podrá exportar su información y ContabFlow eliminará o anonimizará los datos según la política vigente y las obligaciones legales de conservación.',
    '',
    '8. ACEPTACIÓN',
    'La aceptación en línea de este documento —con registro de nombre, correo, fecha, hora y huella digital (hash) del texto aceptado— constituye manifestación de voluntad de las partes. La firma electrónica, cuando se incorpore, se regirá por la normativa ecuatoriana aplicable.',
    '',
    `Documento generado el ${fmtDay(new Date())} para ${cliente}.`,
  ].join('\n');
}

export function renderAddendum(input: { companyName: string; title: string; body: string; reason: string }): string {
  return [
    `ADENDA AL CONTRATO DE PRESTACIÓN DE SERVICIOS — CONTABFLOW`,
    `Plantilla: ${TEMPLATE_VERSION} (adenda)`,
    '',
    `Empresa: ${input.companyName}`,
    `Asunto: ${input.title}`,
    `Motivo: ${input.reason}`,
    '',
    input.body.trim(),
    '',
    'En lo no modificado por esta adenda, el contrato original sigue vigente. La aceptación en línea registra nombre, correo, fecha, hora y huella digital (hash) de este texto.',
    `Documento generado el ${fmtDay(new Date())}.`,
  ].join('\n');
}

/** Estado visible de una empresa según su contrato más reciente. */
export function deriveStatus(doc: LegalDoc | null, now = new Date()): ContractStatus {
  if (!doc) return 'sin_contrato';
  if (doc.status === 'accepted') {
    if (doc.endsAt && new Date(doc.endsAt).getTime() < now.getTime()) return 'vencido';
    if (doc.endsAt && new Date(doc.endsAt).getTime() - now.getTime() <= 30 * DAY) return 'por_vencer';
    return 'accepted';
  }
  if (doc.status === 'sent' || doc.status === 'draft' || doc.status === 'void') return doc.status;
  return 'draft';
}

/** Empresa paga activa sin contrato aceptado vigente: la alerta que importa. */
export function paidWithoutContract(c: CompanyRow, status: ContractStatus, now = new Date()) {
  const paid = c.plan !== 'trial' && (PLAN_PRICES[c.plan] ?? 0) > 0;
  const active = c.subscriptionStatus === 'active' && (!c.planExpiresAt || new Date(c.planExpiresAt).getTime() > now.getTime());
  return paid && active && !c.isTestAccount && status !== 'accepted' && status !== 'por_vencer';
}

export type LegalRow = { company: CompanyRow; contract: LegalDoc | null; status: ContractStatus; alert: boolean };
const norm = (v: unknown) => clean(v).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export function filterLegal(rows: LegalRow[], f: { status?: string; q?: string }) {
  const q = norm(f.q);
  return rows.filter((r) =>
    (!f.status || (f.status === 'alert' ? r.alert : r.status === f.status)) &&
    (!q || [r.company.name, r.company.legalName, r.company.ruc, r.company.ownerEmail].some((x) => norm(x).includes(q))));
}

export const LEGAL_ACTIONS = ['generate', 'send', 'manual_accept', 'void', 'addendum'] as const;
export type LegalAction = (typeof LEGAL_ACTIONS)[number];
export function validateLegalAction(input: Record<string, unknown>):
  | { ok: true; action: LegalAction; contractId: string; email: string; name: string; channel: string; title: string; body: string; reason: string }
  | { ok: false; error: string } {
  const action = clean(input.action) as LegalAction;
  if (!(LEGAL_ACTIONS as readonly string[]).includes(action)) return { ok: false, error: 'Acción legal no soportada.' };
  const v = {
    action, contractId: clean(input.contractId), email: clean(input.email).toLowerCase(),
    name: clean(input.name).slice(0, 160), channel: clean(input.channel).slice(0, 80),
    title: clean(input.title).slice(0, 160), body: clean(input.body).slice(0, 8000),
    reason: clean(input.reason).slice(0, 1000),
  };
  if (action !== 'generate' && action !== 'addendum' && !v.contractId) return { ok: false, error: 'Falta el contrato.' };
  if (action === 'send' && v.email && !v.email.includes('@')) return { ok: false, error: 'Correo de destino inválido.' };
  if (action === 'manual_accept') {
    if (v.name.length < 3) return { ok: false, error: 'Indica quién aceptó (nombre).' };
    if (!v.email.includes('@')) return { ok: false, error: 'Indica el correo de quien aceptó.' };
    if (!v.channel) return { ok: false, error: 'Indica el canal de aceptación (p. ej. correo, presencial, WhatsApp).' };
  }
  if (action === 'void' && v.reason.length < 8) return { ok: false, error: 'Anular exige motivo (mínimo 8 caracteres).' };
  if (action === 'addendum') {
    if (v.title.length < 4) return { ok: false, error: 'La adenda necesita un asunto.' };
    if (v.body.length < 20) return { ok: false, error: 'El texto de la adenda es demasiado corto.' };
    if (v.reason.length < 8) return { ok: false, error: 'La adenda exige motivo (mínimo 8 caracteres).' };
  }
  return { ok: true, ...v };
}

export function validateAcceptance(input: Record<string, unknown>):
  | { ok: true; name: string; email: string } | { ok: false; error: string } {
  const name = clean(input.name).slice(0, 160);
  const email = clean(input.email).toLowerCase();
  if (name.length < 3) return { ok: false, error: 'Escribe tu nombre completo.' };
  if (!email.includes('@')) return { ok: false, error: 'Escribe un correo válido.' };
  if (input.accepted !== true) return { ok: false, error: 'Debes marcar la casilla de aceptación.' };
  return { ok: true, name, email };
}
