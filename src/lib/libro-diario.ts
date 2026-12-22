/** Reglas del Libro diario agrupado por fecha (O-27). */

type Asiento = {
  id: string;
  status: string;
  date: string;
  ref?: { module?: string; operationId?: string } | null;
  totals: { debe: number; haber: number };
};

const MODULOS: Record<string, string> = {
  accounts_payable_payment: 'Pago a proveedor',
  accounts_payable_payment_reversal: 'Reverso de pago',
  accounts_receivable_collection: 'Cobro',
  accounts_receivable_collection_reversal: 'Reverso de cobro',
  accounts_receivable_withholding: 'Retención recibida',
  'activos-fijos': 'Activos fijos',
  apertura: 'Saldos iniciales',
  compras: 'Compra',
  purchases: 'Compra',
  purchase_void: 'Compra anulada',
  conciliacion: 'Conciliación bancaria',
  depreciacion: 'Depreciación',
  facturacion: 'Factura',
  facturas: 'Factura',
  kardex: 'Inventario',
  'kardex-ajuste': 'Ajuste de inventario',
  manual: 'Manual',
  nomina: 'Nómina',
  'nomina-pago': 'Pago de nómina',
  'notas-credito': 'Nota de crédito',
  notascredito: 'Nota de crédito',
  'notas-debito': 'Nota de débito',
  pos: 'Punto de venta',
  produccion: 'Producción',
  retenciones: 'Retención',
  reversal: 'Reverso',
  tesoreria: 'Tesorería',
  tributos: 'Impuestos',
  'tributos-sri': 'Impuestos',
};

/** Nombre legible del origen de un asiento. */
export function moduloDelAsiento(module?: string | null): string {
  const clave = String(module ?? '').trim();
  if (!clave) return 'Manual';
  return MODULOS[clave.toLowerCase()] ?? clave.charAt(0).toUpperCase() + clave.slice(1).replace(/[_-]+/g, ' ');
}

/** Lo que encuentra el buscador además de la descripción. */
export function textoBuscableDelAsiento(a: Asiento): string {
  return [a.id, moduloDelAsiento(a.ref?.module), a.ref?.module, a.ref?.operationId].filter(Boolean).join(' ');
}

/** Resumen de una fecha. El total no incluye borradores, que aún no están en los libros. */
export function diaDelDiario(asientos: Asiento[]) {
  const cents = (n: number) => Math.round(Number(n || 0) * 100);
  const enLibros = asientos.filter((a) => a.status !== 'DRAFT');
  return {
    cantidad: asientos.length,
    borradores: asientos.length - enLibros.length,
    descuadrados: asientos.filter((a) => cents(a.totals.debe) !== cents(a.totals.haber)).length,
    total: enLibros.reduce((s, a) => s + cents(a.totals.debe), 0) / 100,
  };
}
