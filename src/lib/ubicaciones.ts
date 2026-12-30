/**
 * Ubicación de los clientes en un mercado o recorrido (O-30): asociación → pasillo → bloque.
 * El catálogo es de cada empresa y su orden es el del recorrido. Local y referencia se escriben a mano.
 */

/** `bloques`: 0 si el pasillo no se divide en bloques (o aún no se sabe). Puede variar dentro de una asociación. */
export type Pasillo = { id: string; nombre: string; bloques: number };
export type Asociacion = { id: string; nombre: string; pasillos: Pasillo[] };
export type Ubicacion = { asociacionId: string; pasilloId: string; bloque: number | null; local: string; referencia: string; fueraMayorista?: boolean };

export const MAX_BLOQUES = 20;
const MAX_ASOCIACIONES = 60;
const MAX_PASILLOS = 100;

const clean = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const clave = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const idValido = (v: unknown) => /^[\w-]{1,40}$/.test(String(v ?? ''));

/**
 * Mercado Mayorista Textil de Ambato. Solo están confirmados los bloques de Pueblos Unidos: 3, y 2 en Quisapincha.
 * Corrección de César (2026-12-24, manda sobre plano/prototipo): 22 de Enero tiene tres pasajes,
 * 9 de Octubre tiene seis pasajes y Las Rosas pertenece a Unidad Nacional.
 */
const MAYORISTA_TEXTIL: Array<[string, number, string[]]> = [
  ['Juan Montalvo', 0, ['Capulíes', 'Las Uvas', 'Los Duraznos', 'Las Moras', 'Las Claudias', 'Las Frutillas', 'Las Manzanas', 'Las Peras']],
  ['Unidad Nacional', 0, ['Las Gardenias', 'Los Claveles', 'Las Margaritas', 'Los Girasoles', 'Las Rosas']],
  ['9 de Octubre', 0, ['Pasaje 1', 'Pasaje 2', 'Pasaje 3', 'Pasaje 4', 'Pasaje 5', 'Pasaje 6']],
  ['La Merced', 0, ['Ventas varias', 'Comidas']],
  ['22 de Enero', 0, ['Pasaje 1', 'Pasaje 2', 'Pasaje 3']],
  ['Pueblos Unidos', 3, ['Ambato', 'Pelileo', 'Baños', 'Patate', 'Píllaro', 'Quero', 'Mocha', 'Quisapincha']],
  ['6 de Junio', 0, ['Pasaje Azul', 'Paraíso del Jeans', 'Los Nardos', 'Los Nogales', 'Las Palmas']],
  ['15 de Agosto', 0, ['Los Pinos']],
];

export const plantillaMayoristaTextil = (): Asociacion[] =>
  MAYORISTA_TEXTIL.map(([nombre, bloques, pasillos], i) => ({
    id: `mta-${i + 1}`,
    nombre,
    pasillos: pasillos.map((p, j) => ({ id: `mta-${i + 1}-${j + 1}`, nombre: p, bloques: p === 'Quisapincha' ? 2 : bloques })),
  }));

export function sanitizarCatalogo(raw: unknown): { asociaciones: Asociacion[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: 'Lista de asociaciones inválida.' };
  if (raw.length > MAX_ASOCIACIONES) return { error: `Máximo ${MAX_ASOCIACIONES} asociaciones.` };
  const ids = new Set<string>();
  const nombres = new Set<string>();
  const asociaciones: Asociacion[] = [];
  for (const a of raw) {
    const nombre = clean(a?.nombre, 60);
    if (!nombre) return { error: 'Hay una asociación sin nombre.' };
    if (nombres.has(clave(nombre))) return { error: `La asociación ${nombre} está repetida.` };
    nombres.add(clave(nombre));
    if (!Array.isArray(a?.pasillos) || a.pasillos.length > MAX_PASILLOS) return { error: `Los pasillos de ${nombre} no son válidos.` };
    if (!idValido(a?.id) || ids.has(String(a.id))) return { error: `La asociación ${nombre} no es válida.` };
    ids.add(String(a.id));
    const propios = new Set<string>();
    const pasillos: Pasillo[] = [];
    for (const p of a.pasillos) {
      const pn = clean(p?.nombre, 60);
      if (!pn) return { error: `Hay un pasillo sin nombre en ${nombre}.` };
      if (propios.has(clave(pn))) return { error: `El pasillo ${pn} está repetido en ${nombre}.` };
      propios.add(clave(pn));
      if (!idValido(p?.id) || ids.has(String(p.id))) return { error: `El pasillo ${pn} no es válido.` };
      ids.add(String(p.id));
      const bloques = Number(p.bloques ?? 0);
      if (!Number.isInteger(bloques) || bloques < 0 || bloques > MAX_BLOQUES) return { error: `Los bloques de ${pn} deben ir de 0 a ${MAX_BLOQUES}.` };
      pasillos.push({ id: String(p.id), nombre: pn, bloques });
    }
    asociaciones.push({ id: String(a.id), nombre, pasillos });
  }
  return { asociaciones };
}

/** null si el cliente no tiene ubicación en el recorrido (usa solo su dirección). */
export function sanitizarUbicacion(raw: any, catalogo: Asociacion[]): { ubicacion: Ubicacion | null } | { error: string } {
  // Fuera del mayorista: referencia libre, sin asociación ni pasillo.
  if (raw?.fueraMayorista === true) {
    const referencia = clean(raw.referencia, 160);
    if (!referencia) return { error: 'Fuera del mayorista, escribe una referencia para cobrar.' };
    return { ubicacion: { asociacionId: '', pasilloId: '', bloque: null, local: clean(raw.local, 30), referencia, fueraMayorista: true } };
  }
  if (!raw || !raw.asociacionId) return { ubicacion: null };
  const a = catalogo.find((x) => x.id === raw.asociacionId);
  if (!a) return { error: 'La asociación elegida ya no existe.' };
  const p = a.pasillos.find((x) => x.id === raw.pasilloId);
  if (!p) return { error: `Elige un pasillo de ${a.nombre}.` };
  const sinBloque = raw.bloque === null || raw.bloque === undefined || raw.bloque === '';
  const bloque = sinBloque ? null : Number(raw.bloque);
  if (bloque !== null && (!Number.isInteger(bloque) || bloque < 1 || bloque > p.bloques)) {
    return { error: p.bloques ? `El pasillo ${p.nombre} tiene bloques del 1 al ${p.bloques}.` : `El pasillo ${p.nombre} no tiene bloques.` };
  }
  return { ubicacion: { asociacionId: a.id, pasilloId: p.id, bloque, local: clean(raw.local, 30), referencia: clean(raw.referencia, 120) } };
}

export function textoUbicacion(u: Ubicacion | null | undefined, catalogo: Asociacion[]): string {
  if (u?.fueraMayorista) return ['Fuera del mayorista', u.referencia].filter(Boolean).join(' · ');
  const a = u && catalogo.find((x) => x.id === u.asociacionId);
  if (!u || !a) return '';
  const p = a.pasillos.find((x) => x.id === u.pasilloId)?.nombre ?? '';
  return [
    a.nombre,
    p && (/^(pasaje|pasillo)\b/i.test(p) ? p : `Pasillo ${p}`),
    u.bloque ? `Bloque ${u.bloque}` : '',
    u.local && (/^\d/.test(u.local) ? `Local ${u.local}` : u.local),
    u.referencia,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Orden del recorrido: asociación, pasillo, bloque y local. Sin ubicación, al final. */
export function compararRecorrido(a: Ubicacion | null | undefined, b: Ubicacion | null | undefined, catalogo: Asociacion[]): number {
  const pos = (u: Ubicacion | null | undefined) => {
    const i = u ? catalogo.findIndex((x) => x.id === u.asociacionId) : -1;
    if (i < 0) return [Infinity, 0, 0];
    return [i, catalogo[i].pasillos.findIndex((x) => x.id === u!.pasilloId), u!.bloque ?? 0];
  };
  const [x, y] = [pos(a), pos(b)];
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return (a?.local ?? '').localeCompare(b?.local ?? '', 'es', { numeric: true });
}

/** Motivo por el que el catálogo nuevo dejaría clientes sin ubicación, o null. */
export function clientesHuerfanos(nuevo: Asociacion[], actual: Asociacion[], ubicaciones: Array<Ubicacion | null | undefined>): string | null {
  const cuenta = new Map<string, number>();
  for (const u of ubicaciones) {
    if (!u) continue;
    const a = nuevo.find((x) => x.id === u.asociacionId);
    const antes = actual.find((x) => x.id === u.asociacionId);
    const p = a?.pasillos.find((x) => x.id === u.pasilloId);
    let que = '';
    if (!a) que = `la asociación ${antes?.nombre ?? ''}`.trim();
    else if (!p) que = `el pasillo ${antes?.pasillos.find((x) => x.id === u.pasilloId)?.nombre ?? ''} de ${a.nombre}`;
    else if (u.bloque && u.bloque > p.bloques) que = `el bloque ${u.bloque} de ${p.nombre}`;
    if (que) cuenta.set(que, (cuenta.get(que) ?? 0) + 1);
  }
  const [primero] = cuenta;
  if (!primero) return null;
  const [que, n] = primero;
  return `No se puede quitar ${que}: ${n === 1 ? 'hay 1 cliente' : `hay ${n} clientes`} ahí. Cámbiales la ubicación primero.`;
}
