/**
 * M-26 opción A: XML de casilleros para importar/revisar en el DIMM y checklist
 * de presentación. El SRI no publica API de presentación ni el esquema del XML
 * del DIMM: este archivo lleva los casilleros calculados en estructura simple
 * y debe validarse contra el DIMM real antes de prometer compatibilidad total.
 */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

/** Aplana {ventas:{cas401:..},resumen:{cas902:..}} a {401:..,902:..}. */
export function flattenCasilleros(input: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {};
  const walk = (v: unknown) => {
    if (!v || typeof v !== 'object') return;
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      const m = k.match(/^cas(\d{3})$/);
      if (m && typeof val === 'number' && Number.isFinite(val)) out[m[1]] = val;
      else walk(val);
    }
  };
  walk(input);
  return out;
}

export function buildDimmXml(input: {
  formulario: '104' | '103' | '102';
  ruc?: string;
  razonSocial?: string;
  anio: number;
  mes: number;
  casilleros: Record<string, unknown>;
}): string {
  const flat = flattenCasilleros(input.casilleros);
  const campos = Object.keys(flat).sort().map((c) => `    <campo numero="${c}">${money(flat[c])}</campo>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<declaracion>
  <formulario>${input.formulario}</formulario>
  <ruc>${esc(input.ruc || '')}</ruc>
  <razonSocial>${esc(input.razonSocial || '')}</razonSocial>
  <periodo>
    <anio>${input.anio}</anio>
    <mes>${String(input.mes).padStart(2, '0')}</mes>
  </periodo>
  <casilleros>
${campos}
  </casilleros>
</declaracion>
`;
}

export const DIMM_CHECKLIST = [
  'Descarga el XML de casilleros desde ContabFlow.',
  'Entra a SRI en Línea con tu RUC y clave: Declaraciones → Elaboración y envío de declaraciones.',
  'Copia los casilleros del XML y verifica que el total a pagar coincide con ContabFlow.',
  'Envía la declaración y guarda el número de formulario.',
  'Vuelve a ContabFlow y marca el periodo como declarado con ese número.',
];
