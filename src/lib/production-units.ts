/** Unidades de medida de Producción: la pantalla y el servidor convierten igual. */
export const MEASUREMENT_UNITS = ['unidad', 'gramos', 'kilogramos', 'libras', 'mililitros', 'litros', 'galones'] as const;
export type MeasurementUnit = (typeof MEASUREMENT_UNITS)[number];

const UNITS: Record<string, { family: 'weight' | 'volume' | 'count'; factor: number }> = {
  gramos: { family: 'weight', factor: 1 },
  kilogramos: { family: 'weight', factor: 1000 },
  // Libra real (avoirdupois): 453,59237 g exactos.
  libras: { family: 'weight', factor: 453.59237 },
  mililitros: { family: 'volume', factor: 1 },
  litros: { family: 'volume', factor: 1000 },
  galones: { family: 'volume', factor: 3785.41 },
  unidad: { family: 'count', factor: 1 },
};

const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const unitOf = (unit?: string) => UNITS[normalize(unit || 'unidad')] ?? UNITS.unidad;

/** Cantidad en la unidad del inventario; null si las unidades no son de la misma familia. */
export function toInventoryQuantity(quantity: number, unit: string | undefined, inventoryUnit: string | undefined): number | null {
  const from = unitOf(unit);
  const to = unitOf(inventoryUnit);
  if (from.family !== to.family) return null;
  return Math.round(((Number(quantity) || 0) * from.factor * 1e6) / to.factor) / 1e6;
}

export const unitOptionsFor = (inventoryUnit?: string) => MEASUREMENT_UNITS.filter((u) => unitOf(u).family === unitOf(inventoryUnit).family);

/** La unidad del inventario si Producción la conoce; si no, la primera de su familia. */
export const defaultUnitFor = (inventoryUnit?: string): MeasurementUnit =>
  MEASUREMENT_UNITS.find((u) => u === normalize(inventoryUnit || 'unidad')) ?? unitOptionsFor(inventoryUnit)[0] ?? 'unidad';
