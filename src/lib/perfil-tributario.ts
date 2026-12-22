/**
 * Asistente tributario al crear la empresa (prototipo p66 aprobado). Lógica pura.
 *
 * Basado en la hoja «SRI» de César (Drive, dic-2026): naturaleza legal y formas jurídicas, régimen
 * tributario y calificaciones de los catastros del SRI. Todo es SUGERENCIA: el régimen y las
 * calificaciones los asigna el SRI; el usuario confirma que revisó su RUC antes de guardar.
 *
 * Puntos marcados para verificar (no se aplican como reglas automáticas):
 * - Leyenda de «Gran contribuyente» en comprobantes: se guarda la calificación, no se agrega leyenda.
 * - Obligación de llevar contabilidad de personas naturales: los umbrales legales miran ingresos,
 *   capital y gastos; con más de USD 300.000 se sugiere «probablemente sí».
 * - La lista de actividades excluidas del RIMPE es la de la hoja; la oficial es más larga.
 */

import { resolucionAgente, resolucionEspecial } from './resoluciones-sri';

export type Categoria = 'natural' | 'sociedad' | 'publica';
export type RegimenId = 'np' | 'emp' | 'general' | 'sectorial';

export const FORMAS: Record<Categoria, { id: string; t: string; d: string }[]> = {
  natural: [
    { id: 'pn-actividad', t: 'Ciudadano con actividad económica', d: 'Nacional o extranjero que vende bienes o servicios' },
    { id: 'pn-profesional', t: 'Profesional en libre ejercicio', d: 'Médicos, abogados, consultores, contadores…' },
    { id: 'pn-sucesion', t: 'Sucesión indivisa', d: 'Bienes hereditarios sin partición' },
    { id: 'pn-agro', t: 'Actividad agrícola, pecuaria o forestal', d: 'Producción del campo' },
  ],
  sociedad: [
    { id: 'sa', t: 'Sociedad Anónima (S.A.)', d: 'Superintendencia de Compañías' },
    { id: 'ltda', t: 'Cía. Ltda.', d: 'Superintendencia de Compañías' },
    { id: 'sas', t: 'S.A.S.', d: 'Sociedad por Acciones Simplificada' },
    { id: 'mixta', t: 'Economía mixta / Nombre colectivo / Comandita', d: 'Superintendencia de Compañías' },
    { id: 'sucursal', t: 'Sucursal de compañía extranjera', d: 'Domiciliada en Ecuador' },
    { id: 'financiero', t: 'Sistema financiero, seguros o EPS', d: 'Bancos, cooperativas, mutualistas, aseguradoras, fondos' },
    { id: 'sinlucro', t: 'Sin fines de lucro', d: 'Fundaciones, ONG, clubes, condominios, gremios, partidos' },
    { id: 'patrimonio', t: 'Ente sin personería (tributa como sociedad)', d: 'Fideicomisos, consorcios, sociedades de hecho, establecimientos permanentes' },
  ],
  publica: [
    { id: 'estado', t: 'Organismo del Estado', d: 'Funciones Ejecutiva, Legislativa, Judicial, Electoral o Transparencia' },
    { id: 'gad', t: 'GAD', d: 'Municipio, prefectura o junta parroquial' },
    { id: 'ep', t: 'Empresa pública (EP)', d: '' },
    { id: 'otros-pub', t: 'Universidad, banca pública o seguridad social', d: 'IESS, ISSFA, ISSPOL…' },
  ],
};

export const INGRESOS = [
  { id: 'hasta20', t: 'Hasta $20.000' },
  { id: 'hasta300', t: '$20.000 – $300.000' },
  { id: 'mas300', t: 'Más de $300.000' },
] as const;
export type RangoIngresos = (typeof INGRESOS)[number]['id'];

export const ACTIVIDADES: { id: string; t: string; excluida: boolean; sector?: string }[] = [
  { id: 'comercio', t: 'Comercio (tienda, venta de productos)', excluida: false },
  { id: 'servicios', t: 'Servicios en general', excluida: false },
  { id: 'profesional', t: 'Servicios profesionales / consultoría', excluida: true },
  { id: 'construccion', t: 'Construcción', excluida: true },
  { id: 'transporte', t: 'Transporte', excluida: true },
  { id: 'agro', t: 'Agropecuaria / banano', excluida: true, sector: 'Sector agropecuario: Impuesto a la Renta Único' },
  { id: 'mineria', t: 'Minería / hidrocarburos', excluida: true, sector: 'Minería e hidrocarburos: contratos específicos del sector' },
  { id: 'capital', t: 'Rentas de capital (arriendos, inversiones)', excluida: true },
];
/** Las entidades públicas no eligen actividad comercial. */
export const ACTIVIDAD_PUBLICA = { id: 'publico', t: 'Servicio público', excluida: true };

export const CALIFICACIONES = [
  { id: 'especial', t: 'Contribuyente especial', d: 'Calificado por resolución del SRI.', resolucion: true, efectos: ['Retienes IR e IVA en todas tus compras', 'Presentas anexos adicionales (ATS)'] },
  { id: 'agente', t: 'Agente de retención', d: 'Por catastro del SRI o por ley.', resolucion: true, efectos: ['Retienes IR e IVA al pagar a proveedores'] },
  { id: 'gran', t: 'Gran contribuyente', d: 'Designado por el SRI (Dirección Nacional de Grandes Contribuyentes).', resolucion: true, verificar: true, efectos: ['Control especializado del SRI'] },
  { id: 'exportador', t: 'Exportador habitual', d: 'Inscrito en el catastro de exportadores.', resolucion: false, efectos: ['Derecho a devolución de IVA'] },
  { id: 'artesano', t: 'Artesano calificado', d: 'Con calificación vigente de la JNDA o el MIPRO.', resolucion: false, efectos: ['IVA 0% en bienes y servicios artesanales propios'] },
] as const;
export type CalificacionId = (typeof CALIFICACIONES)[number]['id'];

export function categoriaRuc(ruc: string): { ok: true; categoria: Categoria; texto: string; motivo: string } | { ok: false; motivo: string } {
  const r = String(ruc ?? '').replace(/\D/g, '');
  if (r.length !== 13 || !r.endsWith('001')) return { ok: false, motivo: 'Deben ser 13 dígitos y terminar en 001.' };
  const d = Number(r[2]);
  if (d <= 5) return { ok: true, categoria: 'natural', texto: 'Persona natural', motivo: `Tercer dígito ${d} (0 a 5): RUC de persona natural (cédula + 001).` };
  if (d === 6) return { ok: true, categoria: 'publica', texto: 'Entidad del sector público', motivo: 'Tercer dígito 6: sociedad pública.' };
  if (d === 9) return { ok: true, categoria: 'sociedad', texto: 'Sociedad privada', motivo: 'Tercer dígito 9: persona jurídica o ente que tributa como sociedad.' };
  return { ok: false, motivo: `El tercer dígito ${d} no corresponde a ningún tipo de RUC.` };
}

export function sugerirRegimen(categoria: Categoria, rango: RangoIngresos, actividadId: string): { id: RegimenId; texto: string; motivo: string } {
  const act = actividadId === ACTIVIDAD_PUBLICA.id ? ACTIVIDAD_PUBLICA : ACTIVIDADES.find((a) => a.id === actividadId);
  if (categoria === 'publica') return { id: 'general', texto: 'Régimen General (sector público)', motivo: 'Las entidades públicas no aplican al RIMPE.' };
  if (!act) throw new Error('Actividad no válida.');
  if ('sector' in act && act.sector) return { id: 'sectorial', texto: 'Régimen especial sectorial', motivo: `${act.sector}. Reglas y formularios propios del sector.` };
  if (act.excluida) return { id: 'general', texto: 'Régimen General', motivo: `«${act.t}» está excluida del RIMPE.` };
  if (rango === 'hasta20' && categoria === 'natural') return { id: 'np', texto: 'RIMPE – Negocio Popular', motivo: 'Persona natural con ingresos hasta $20.000 y actividad no excluida.' };
  if (rango === 'hasta20' || rango === 'hasta300') {
    return { id: 'emp', texto: 'RIMPE – Emprendedor', motivo: `${rango === 'hasta20' ? 'Las sociedades no pueden ser Negocio Popular. ' : ''}Ingresos de hasta $300.000.` };
  }
  return { id: 'general', texto: 'Régimen General', motivo: 'Ingresos superiores a $300.000.' };
}

export function sugerirContabilidad(categoria: Categoria, rango: RangoIngresos): { obligado: boolean; texto: string; motivo: string; verificar?: boolean } {
  if (categoria === 'sociedad') return { obligado: true, texto: 'Sí', motivo: 'Las sociedades siempre están obligadas a llevar contabilidad.' };
  if (categoria === 'publica') return { obligado: true, texto: 'Sí (gubernamental)', motivo: 'Contabilidad gubernamental o NIIF según el ente.' };
  if (rango === 'mas300') {
    return { obligado: true, texto: 'Probablemente sí', verificar: true, motivo: 'Las personas naturales que superan los umbrales legales de ingresos, capital o gastos deben llevar contabilidad firmada por contador.' };
  }
  return { obligado: false, texto: 'No', motivo: 'Registro de ingresos y egresos (sin contabilidad formal). Si tu RUC dice «obligado», cámbialo en Configuración fiscal.' };
}

export type RespuestasAsistente = {
  ruc: string;
  razonSocial: string;
  forma: string;
  rangoIngresos: RangoIngresos;
  actividad: string;
  calificaciones: Partial<Record<CalificacionId, boolean>>;
  resoluciones?: Partial<Record<CalificacionId, string>>;
};

/** Valida las respuestas y arma lo que se guarda. Lanza Error con un mensaje para el usuario. */
export function resolverPerfil(input: RespuestasAsistente) {
  const ruc = String(input.ruc ?? '').replace(/\D/g, '');
  const cat = categoriaRuc(ruc);
  if (!cat.ok) throw new Error(`RUC no válido. ${cat.motivo}`);
  const razonSocial = String(input.razonSocial ?? '').trim().replace(/\s+/g, ' ');
  if (razonSocial.length < 3) throw new Error('Escribe la razón social como está en el RUC.');
  const forma = FORMAS[cat.categoria].find((f) => f.id === input.forma);
  if (!forma) throw new Error('Elige una forma jurídica que corresponda a tu tipo de RUC.');
  if (!INGRESOS.some((i) => i.id === input.rangoIngresos)) throw new Error('Elige el rango de ingresos.');
  const actividad = cat.categoria === 'publica' ? ACTIVIDAD_PUBLICA.id : input.actividad;
  if (cat.categoria !== 'publica' && !ACTIVIDADES.some((a) => a.id === actividad)) throw new Error('Elige la actividad principal.');

  const regimen = sugerirRegimen(cat.categoria, input.rangoIngresos, actividad);
  const contabilidad = sugerirContabilidad(cat.categoria, input.rangoIngresos);
  const calif: Partial<Record<CalificacionId, boolean>> = {};
  const resoluciones: Partial<Record<CalificacionId, string>> = {};
  for (const c of CALIFICACIONES) {
    if (input.calificaciones?.[c.id] !== true) continue;
    calif[c.id] = true;
    const res = String(input.resoluciones?.[c.id] ?? '').trim().slice(0, 60);
    const problema = problemaResolucion(c.id, res);
    if (problema) throw new Error(problema);
    if (c.resolucion && res) resoluciones[c.id] = c.id === 'agente' ? resolucionAgente(res) : res;
  }

  const obligaciones = {
    contribuyente_rimpe: regimen.id === 'np' || regimen.id === 'emp',
    negocio_popular: regimen.id === 'np',
    obligado_contabilidad: contabilidad.obligado,
    contribuyente_especial: Boolean(calif.especial),
    contribuyente_especial_resolucion: resoluciones.especial ?? '',
    agente_retencion: Boolean(calif.agente),
    agente_retencion_resolucion: resoluciones.agente ?? '',
  };

  return {
    ruc,
    razonSocial,
    categoria: cat.categoria,
    forma: forma.id,
    rangoIngresos: input.rangoIngresos,
    actividad,
    regimen,
    contabilidad,
    calificaciones: calif,
    resoluciones,
    obligaciones,
    leyendas: leyendas(regimen.id, calif, resoluciones),
    obligacionesPrincipales: obligacionesPrincipales(regimen.id, calif),
  };
}

/** H-02: qué le falta al número de resolución para poder ir en el comprobante, o '' si está bien. */
export function problemaResolucion(id: CalificacionId, valor: string | undefined): string {
  const v = String(valor ?? '').trim();
  if (id === 'especial' && !resolucionEspecial(v)) return 'Contribuyente especial: escribe el número de resolución (3 a 13 letras o números, sin guiones).';
  if (id === 'agente' && v && !resolucionAgente(v)) return 'Agente de retención: escribe la resolución completa (NAC-DNCRASC20-00000001) o solo su número final.';
  return '';
}

export function leyendas(regimen: RegimenId, calif: Partial<Record<CalificacionId, boolean>>, res: Partial<Record<CalificacionId, string>>) {
  const out: string[] = [];
  // Mismas leyendas que pone src/lib/sri.ts (leyendaRimpe) al emitir.
  if (regimen === 'np') out.push('CONTRIBUYENTE NEGOCIO POPULAR - RÉGIMEN RIMPE');
  if (regimen === 'emp') out.push('CONTRIBUYENTE RÉGIMEN RIMPE');
  // Sin un número válido no se promete la leyenda: el comprobante tampoco la lleva (H-03).
  if (calif.especial && resolucionEspecial(res.especial)) out.push(`Contribuyente especial Nro. ${resolucionEspecial(res.especial)}`);
  if (calif.agente && resolucionAgente(res.agente)) out.push(`Agente de Retención Resolución No. ${resolucionAgente(res.agente)}`);
  return out;
}

export function obligacionesPrincipales(regimen: RegimenId, calif: Partial<Record<CalificacionId, boolean>>) {
  const out: string[] = [];
  if (regimen === 'np') out.push('Notas de venta o factura electrónica con leyenda Negocio Popular', 'Cuota fija anual de Impuesto a la Renta', 'No declaras IVA ni retienes');
  if (regimen === 'emp') out.push('Factura electrónica obligatoria', 'IR con tabla progresiva sobre ingresos brutos', 'IVA semestral');
  if (regimen === 'general') out.push('Factura electrónica', 'IR sobre utilidad (ingresos – gastos deducibles)', 'IVA mensual (semestral si solo vendes tarifa 0%)');
  if (regimen === 'sectorial') out.push('Reglas y formularios propios de tu sector');
  for (const c of CALIFICACIONES) if (calif[c.id]) out.push(...c.efectos);
  return [...new Set(out)];
}
