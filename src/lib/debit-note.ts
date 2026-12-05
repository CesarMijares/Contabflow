import { HttpError } from '@/lib/http-error';
import { IVA_TARIFAS_PERMITIDAS } from '@/lib/credit-note';

/**
 * Nota de débito electrónica (código 05): cargos adicionales sobre una factura
 * AUTORIZADA (intereses por mora, costos o gastos, diferencia de precio, recargos).
 */

export const ND_MOTIVOS: Record<string, string> = {
  intereses: 'Intereses por mora',
  costos_gastos: 'Costos o gastos adicionales',
  diferencia_precio: 'Diferencia de precio',
  recargo: 'Recargo',
};

export type DebitNoteMotivo = { razon: string; valor: number };

const clean = (value: unknown) => String(value ?? '').trim();

/**
 * Lee los motivos enviados: lista de {razon, valor} o, en el formato antiguo, un único
 * reasonCode + description + base.
 */
export function normalizeDebitNoteMotivos(body: Record<string, any>): DebitNoteMotivo[] {
  const lista = Array.isArray(body.motivos)
    ? body.motivos
    : [{ razon: '', reasonCode: body.reasonCode, description: body.description, valor: body.base }];
  const motivos = lista
    .map((m: any, index: number) => {
      const etiqueta = ND_MOTIVOS[clean(m?.reasonCode)];
      const detalle = clean(m?.razon) || clean(m?.description);
      const razon = (etiqueta && detalle ? `${etiqueta}: ${detalle}` : detalle || etiqueta || '').slice(0, 300);
      const valor = Number(m?.valor);
      if (!razon && !(valor > 0)) return null;
      if (!razon) throw new HttpError(`Motivo ${index + 1}: describe la razón del cargo.`, 400, 'ND_MOTIVO');
      if (!(valor > 0)) throw new HttpError(`Motivo ${index + 1}: el valor debe ser mayor que 0.`, 400, 'ND_MOTIVO');
      return { razon, valor: Math.round(valor * 100) / 100 };
    })
    .filter((m: DebitNoteMotivo | null): m is DebitNoteMotivo => m !== null);
  if (!motivos.length) throw new HttpError('Agrega al menos un motivo con su valor.', 400, 'ND_MOTIVO');
  return motivos;
}

export function normalizeDebitNoteTarifa(value: unknown) {
  const tarifa = Number(value ?? 15);
  if (!IVA_TARIFAS_PERMITIDAS.includes(tarifa)) {
    throw new HttpError(`La tarifa de IVA ${value}% no es válida.`, 400, 'ND_TARIFA');
  }
  return tarifa;
}
