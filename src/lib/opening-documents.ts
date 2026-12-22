/**
 * Documentos pendientes de apertura (H-08): facturas por cobrar y por pagar anteriores al inicio en
 * ContabFlow. Su saldo ya está en el asiento de apertura, así que no generan asiento, y ya se declararon
 * en el sistema anterior, así que no entran en el 104, el 103 ni el ATS. Sin Firestore.
 */
export type OpeningSide = 'cxc' | 'cxp';
export type OpeningDocInput = { terceroId?: string; tercero: string; numero: string; fecha: string; vence: string; saldo: string | number };
export type OpeningParty = { id: string; nombre: string; ruc: string };

const clean = (value: unknown) => String(value ?? '').trim();
const plain = (value: unknown) => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ');

/** ¿El documento viene de la apertura? Se usa para dejarlo fuera de lo tributario y de emitir/anular. */
export const isOpeningDocument = (data: Record<string, any> | null | undefined) => data?.esApertura === true;

export const OPENING_DOC_BLOCKED =
  'Este documento es de apertura (anterior a ContabFlow). Se cobra o se paga aquí, pero no se emite, anula ni modifica. Si está mal, quítalo en Saldos iniciales.';

/** 3450.00 · 3.450,00 · 3,450.00 · 3450 → centavos. NaN si no se entiende o es ambiguo de más de 2 decimales. */
export function parseSaldoCents(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 100) : NaN;
  const s = clean(value).replace(/[\s$]/g, '');
  const m = s.match(/^(\d{1,3}(?:[.,]\d{3})+|\d+)(?:([.,])(\d{1,2}))?$/);
  if (!m) return NaN;
  const separadores = new Set(m[1].replace(/\d/g, '').split('').filter(Boolean));
  if (separadores.size > 1 || (m[2] && separadores.has(m[2]))) return NaN;
  return Number(m[1].replace(/[.,]/g, '')) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
}

/** aaaa-mm-dd o dd/mm/aaaa → aaaa-mm-dd; vacío si la fecha no existe. */
export function parseFecha(value: unknown): string {
  const s = clean(value).slice(0, 10);
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const iso = dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : s;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : '';
}

/** Busca al cliente o proveedor por id, RUC/cédula o nombre exacto (sin tildes ni mayúsculas). */
export function findParty(input: Pick<OpeningDocInput, 'terceroId' | 'tercero'>, parties: OpeningParty[]): OpeningParty | null {
  if (clean(input.terceroId)) return parties.find((p) => p.id === clean(input.terceroId)) ?? null;
  const texto = plain(input.tercero);
  if (!texto) return null;
  const porRuc = parties.find((p) => p.ruc && plain(p.ruc) === texto);
  if (porRuc) return porRuc;
  const porNombre = parties.filter((p) => plain(p.nombre) === texto);
  return porNombre.length === 1 ? porNombre[0] : null;
}

export type ReviewedOpeningDoc = {
  error: string | null;
  party: OpeningParty | null;
  numero: string;
  fecha: string;
  vence: string;
  saldoCents: number;
  /** Clave para detectar repetidos: el número (por cobrar) o proveedor + número (por pagar). */
  key: string;
};

export const openingDocKey = (side: OpeningSide, partyId: string, numero: string) => (side === 'cxc' ? numero : `${partyId}|${numero}`);

/** Revisa los documentos nuevos contra los terceros, la fecha de apertura y los que ya existen. */
export function reviewOpeningDocs(
  side: OpeningSide,
  docs: OpeningDocInput[],
  parties: OpeningParty[],
  cutoff: string,
  existingKeys: Iterable<string> = []
): ReviewedOpeningDoc[] {
  const vistos = new Set(existingKeys);
  return docs.map((doc) => {
    const party = findParty(doc, parties);
    const numero = clean(doc.numero);
    const fecha = parseFecha(doc.fecha);
    const vence = parseFecha(doc.vence);
    const saldoCents = parseSaldoCents(doc.saldo);
    const key = openingDocKey(side, party?.id ?? '', numero);
    let error: string | null = null;
    if (!party) error = clean(doc.tercero) ? `No existe ${side === 'cxc' ? 'ese cliente' : 'ese proveedor'}: créalo primero.` : `Elige el ${side === 'cxc' ? 'cliente' : 'proveedor'}.`;
    else if (!/^\d{3}-\d{3}-\d{9}$/.test(numero)) error = 'Número: usa el formato 001-001-000000118.';
    else if (vistos.has(key)) error = 'Este documento ya está registrado.';
    else if (!fecha) error = 'Falta la fecha.';
    else if (fecha > cutoff) error = `La fecha debe ser hasta la apertura (${cutoff.split('-').reverse().join('/')}).`;
    else if (!vence || vence < fecha) error = 'El vencimiento no puede ser anterior a la fecha.';
    else if (!(saldoCents > 0)) error = 'Escribe un saldo mayor que cero.';
    if (party && numero) vistos.add(key);
    return { error, party, numero, fecha, vence, saldoCents: saldoCents > 0 ? saldoCents : 0, key };
  });
}

/** Filas pegadas desde Excel: nombre o RUC, número, fecha, vencimiento, saldo. */
export function parsePastedDocs(text: string): { docs: OpeningDocInput[]; skipped: number } {
  const docs: OpeningDocInput[] = [];
  let skipped = 0;
  for (const line of text.split(/\r?\n/).filter((l) => l.trim())) {
    const c = line.split(line.includes('\t') ? '\t' : ';').map((x) => x.trim());
    if (c.length < 5 || !c[0]) skipped += 1;
    else docs.push({ tercero: c[0], numero: c[1], fecha: parseFecha(c[2]), vence: parseFecha(c[3]), saldo: c[4] });
  }
  return { docs, skipped };
}
