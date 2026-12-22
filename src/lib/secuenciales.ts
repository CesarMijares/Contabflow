/**
 * Numeración inicial de los comprobantes electrónicos (H-07). Una empresa que viene de otro sistema
 * escribe el último número emitido de cada comprobante y ContabFlow sigue con el siguiente.
 * Cada ambiente (pruebas, producción) lleva su propia numeración y los números solo suben.
 * Sin Firestore: lo usan la API, la pantalla y las pruebas.
 */
export type SecuencialAmbiente = 'pruebas' | 'produccion';

export const COMPROBANTES = [
  { key: 'factura', label: 'Factura', campo: 'secuencial_por_ambiente' },
  { key: 'nota_credito', label: 'Nota de crédito', campo: 'secuencial_nc_por_ambiente' },
  { key: 'nota_debito', label: 'Nota de débito', campo: 'secuencial_nd_por_ambiente' },
  { key: 'guia_remision', label: 'Guía de remisión', campo: 'secuencial_gr_por_ambiente' },
  { key: 'retencion', label: 'Retención', campo: 'secuencial_ret_por_ambiente' },
  { key: 'liquidacion_compra', label: 'Liquidación de compra', campo: 'secuencial_lc_por_ambiente' },
] as const;

export type ComprobanteKey = (typeof COMPROBANTES)[number]['key'];
export type Secuenciales = Record<ComprobanteKey, number>;
export type CambioSecuencial = { key: ComprobanteKey; label: string; campo: string; de: number; a: number };

/** 999999999 es el último número de la serie: con él ya no habría un próximo. */
export const MAX_ULTIMO_EMITIDO = 999_999_998;

/** Último número usado de cada comprobante en un ambiente. */
export function secuencialesDe(firma: Record<string, any> | null | undefined, ambiente: SecuencialAmbiente): Secuenciales {
  const activo = String(firma?.ambiente ?? '').toLowerCase() === 'produccion' ? 'produccion' : 'pruebas';
  return Object.fromEntries(
    COMPROBANTES.map(({ key, campo }) => {
      const guardado = Number(firma?.[campo]?.[ambiente] ?? 0) || 0;
      // La factura del ambiente activo también vive en secuencial_actual.
      const actual = key === 'factura' && activo === ambiente ? Number(firma?.secuencial_actual ?? 0) || 0 : 0;
      return [key, Math.max(guardado, actual)];
    })
  ) as Secuenciales;
}

/** Revisa un número escrito por la persona. Vacío = sin cambio. */
export function validarUltimoEmitido(valor: unknown, usado: number): { numero: number; error?: string } {
  const texto = String(valor ?? '').trim();
  if (!texto) return { numero: usado };
  if (!/^\d{1,9}$/.test(texto)) return { numero: usado, error: 'Solo números, hasta 9 dígitos.' };
  const numero = Number(texto);
  if (numero < usado) return { numero: usado, error: `No puede bajar de ${usado}: ya se usó en ContabFlow.` };
  if (numero > MAX_ULTIMO_EMITIDO) return { numero: usado, error: 'Es el último número posible de la serie.' };
  return { numero };
}

export function planearSecuenciales(actuales: Secuenciales, pedidos: Record<string, unknown>) {
  const cambios: CambioSecuencial[] = [];
  const errores: string[] = [];
  for (const { key, label, campo } of COMPROBANTES) {
    if (!(key in pedidos)) continue;
    const { numero, error } = validarUltimoEmitido(pedidos[key], actuales[key]);
    if (error) errores.push(`${label}: ${error}`);
    else if (numero !== actuales[key]) cambios.push({ key, label, campo, de: actuales[key], a: numero });
  }
  return { cambios, errores };
}

export const numeroComprobante = (estab: unknown, punto: unknown, secuencial: number) =>
  `${String(estab || '001').padStart(3, '0')}-${String(punto || '001').padStart(3, '0')}-${String(secuencial).padStart(9, '0')}`;
