import { HttpError } from '@/lib/http-error';
import { OPENING_DOC_BLOCKED, isOpeningDocument } from '@/lib/opening-documents';

/**
 * Comprobante de retención electrónico (código 07, esquema 2.0.0).
 *
 * Porcentajes de renta: Resolución NAC-DGERCGC26-00000009 (vigente desde el 1-mar-2026).
 * Porcentajes de IVA: NAC-DGERCGC20-00000061, reformada por NAC-DGERCGC23-00000026.
 * Si el SRI cambia los porcentajes, se actualiza solo este catálogo.
 */
export const CATALOGO_VIGENTE_DESDE = '2026-03-01';

export type ConceptoRetencion = { codigo: string; concepto: string; porcentaje: number };

/** Retención en la fuente de impuesto a la renta (código de impuesto 1). */
export const RETENCIONES_RENTA: ConceptoRetencion[] = [
  { codigo: '312', concepto: 'Transferencia de bienes muebles de naturaleza corporal', porcentaje: 2 },
  { codigo: '307', concepto: 'Servicios donde predomina la mano de obra', porcentaje: 3 },
  { codigo: '3440', concepto: 'Otras retenciones aplicables (porcentaje residual)', porcentaje: 3 },
  { codigo: '303', concepto: 'Honorarios, comisiones y demás pagos a personas naturales profesionales', porcentaje: 10 },
  { codigo: '303A', concepto: 'Servicios profesionales prestados por sociedades', porcentaje: 5 },
  { codigo: '304', concepto: 'Servicios donde predomina el intelecto, distintos del 303 (incluye docentes)', porcentaje: 10 },
  { codigo: '308', concepto: 'Utilización o aprovechamiento de imagen o renombre (personas naturales y sociedades)', porcentaje: 10 },
  { codigo: '309', concepto: 'Medios de comunicación y agencias de publicidad', porcentaje: 3 },
  { codigo: '310', concepto: 'Transporte privado de pasajeros o público o privado de carga', porcentaje: 1 },
  {
    codigo: '312A',
    concepto:
      'Compras al productor: bienes agrícolas, avícolas, pecuarios, apícolas, cunícolas, bioacuáticos, forestales, carnes en estado natural y art. 27.1 LRTI',
    porcentaje: 1,
  },
  {
    codigo: '312C',
    concepto:
      'Compras al comercializador: bienes agrícolas, avícolas, pecuarios, apícolas, cunícolas, bioacuáticos, forestales, carnes en estado natural y art. 27.1 LRTI',
    porcentaje: 1.75,
  },
  { codigo: '319', concepto: 'Arrendamiento mercantil (leasing)', porcentaje: 2 },
  { codigo: '320', concepto: 'Arrendamiento de bienes inmuebles', porcentaje: 10 },
  { codigo: '322', concepto: 'Seguros y reaseguros (base: 10 % de las primas)', porcentaje: 2 },
  { codigo: '343', concepto: 'Otras retenciones al 1% (incluye RIMPE emprendedores)', porcentaje: 1 },
  { codigo: '343A', concepto: 'Energía eléctrica', porcentaje: 2 },
  { codigo: '343B', concepto: 'Construcción de obra material inmueble', porcentaje: 2 },
  { codigo: '332', concepto: 'Compras no sujetas a retención (0%)', porcentaje: 0 },
];

/** Retención de IVA (código de impuesto 2), tabla 20 de la ficha técnica. */
export const RETENCIONES_IVA: ConceptoRetencion[] = [
  { codigo: '1', concepto: 'IVA en bienes (30%)', porcentaje: 30 },
  { codigo: '2', concepto: 'IVA en servicios (70%)', porcentaje: 70 },
  { codigo: '3', concepto: 'IVA al 100% (profesionales, arriendos a personas naturales)', porcentaje: 100 },
  { codigo: '9', concepto: 'IVA en bienes entre contribuyentes especiales (10%)', porcentaje: 10 },
  { codigo: '10', concepto: 'IVA en servicios entre contribuyentes especiales (20%)', porcentaje: 20 },
];

/** Tabla 5 de la ficha técnica: sustento tributario más usados. */
export const SUSTENTOS: Record<string, string> = {
  '01': 'Crédito tributario para IVA',
  '02': 'Costo o gasto para IR, sin crédito tributario de IVA',
  '03': 'Activo fijo con crédito tributario de IVA',
  '04': 'Activo fijo sin crédito tributario de IVA',
  '06': 'Inventario con crédito tributario de IVA',
  '07': 'Inventario sin crédito tributario de IVA',
};

export type RetencionLinea = {
  /** 1 = renta, 2 = IVA. */
  impuesto: '1' | '2';
  codigo: string;
  concepto: string;
  baseImponible: number;
  porcentaje: number;
  valorRetenido: number;
  /** Solo 322: prima ingresada; la base imponible es el 10 % de la prima (guía Formulario 103, casillero 322). */
  primaSeguro?: number;
};

/** Base imponible efectiva de una línea de renta: en seguros (322) es el 10 % de la prima ingresada. */
export function baseEfectivaRentaCents(codigo: string, baseIngresadaCents: number): number {
  return codigo === '322' ? Math.round(baseIngresadaCents * 0.1) : baseIngresadaCents;
}

const clean = (value: unknown) => String(value ?? '').trim();
const cents = (value: unknown) => Math.round((Number(value) || 0) * 100);
const money = (valueCents: number) => valueCents / 100;

/** Bases de la compra agrupadas por tarifa de IVA (para impuestosDocSustento). */
export function purchaseTaxBases(compra: Record<string, any>) {
  const porTarifa = new Map<number, number>();
  const items = Array.isArray(compra.items) ? compra.items : [];
  for (const item of items) {
    const tarifa = Number(item.ivaPorcentaje) || 0;
    const base = cents(item.subtotal ?? Number(item.cantidad) * Number(item.precioCompra));
    porTarifa.set(tarifa, (porTarifa.get(tarifa) ?? 0) + base);
  }
  if (!items.length) {
    const iva = cents(compra.iva);
    const subtotal = cents(compra.subtotal);
    if (iva > 0) porTarifa.set(15, subtotal);
    else porTarifa.set(0, subtotal);
  }
  const bases = [...porTarifa.entries()].map(([tarifa, baseCents]) => ({
    tarifa,
    base: money(baseCents),
    iva: money(Math.round((baseCents * tarifa) / 100)),
  }));
  // El IVA registrado en la compra manda: se ajusta la diferencia de redondeo en la tarifa mayor.
  const ivaCompra = cents(compra.iva);
  const ivaCalculado = bases.reduce((sum, b) => sum + cents(b.iva), 0);
  const mayor = bases.filter((b) => b.tarifa > 0).sort((a, b) => b.tarifa - a.tarifa)[0];
  if (mayor && ivaCompra && ivaCompra !== ivaCalculado) mayor.iva = money(cents(mayor.iva) + ivaCompra - ivaCalculado);
  return {
    bases,
    subtotal: money(bases.reduce((sum, b) => sum + cents(b.base), 0)),
    iva: money(bases.reduce((sum, b) => sum + cents(b.iva), 0)),
  };
}

/**
 * Valida las líneas enviadas contra el catálogo y la compra. El porcentaje lo pone
 * el catálogo (no el navegador) y el valor retenido se recalcula aquí.
 */
export function normalizeWithholdingLines(raw: unknown, compra: Record<string, any>): RetencionLinea[] {
  const lista = Array.isArray(raw) ? raw : [];
  const { subtotal, iva } = purchaseTaxBases(compra);
  const lineas = lista.map((r: any, index) => {
    const impuesto = clean(r?.impuesto) === '2' ? '2' : clean(r?.impuesto) === '1' ? '1' : null;
    if (!impuesto) throw new HttpError(`Retención ${index + 1}: indica si es de renta o de IVA.`, 400, 'RET_IMPUESTO');
    const catalogo = (impuesto === '1' ? RETENCIONES_RENTA : RETENCIONES_IVA).find((c) => c.codigo === clean(r?.codigo));
    if (!catalogo) throw new HttpError(`Retención ${index + 1}: el código ${clean(r?.codigo) || '(vacío)'} no está en la tabla vigente.`, 400, 'RET_CODIGO');
    const ingresadaCents = cents(r?.baseImponible);
    if (ingresadaCents <= 0) throw new HttpError(`Retención ${index + 1}: la base imponible debe ser mayor que 0.`, 400, 'RET_BASE');
    // 322: lo que se ingresa es la prima y la base del casillero es el 10 % de la prima;
    // el porcentaje del catálogo se aplica sobre esa base (guía Formulario 103, «322 y 372»).
    const baseCents = impuesto === '1' ? baseEfectivaRentaCents(catalogo.codigo, ingresadaCents) : ingresadaCents;
    return {
      impuesto,
      codigo: catalogo.codigo,
      concepto: catalogo.concepto,
      baseImponible: money(baseCents),
      porcentaje: catalogo.porcentaje,
      valorRetenido: money(Math.round((baseCents * catalogo.porcentaje) / 100)),
      ...(catalogo.codigo === '322' && impuesto === '1' ? { primaSeguro: money(ingresadaCents) } : {}),
    } as RetencionLinea;
  });
  if (!lineas.length) throw new HttpError('Agrega al menos una retención.', 400, 'RET_VACIA');

  // Contra el subtotal se compara lo ingresado (en 322, la prima), no la base reducida.
  const baseRenta = lineas
    .filter((l) => l.impuesto === '1')
    .reduce((s, l) => s + cents(l.primaSeguro ?? l.baseImponible), 0);
  const baseIva = lineas.filter((l) => l.impuesto === '2').reduce((s, l) => s + cents(l.baseImponible), 0);
  if (baseRenta > cents(subtotal)) {
    throw new HttpError(`La base de renta (${money(baseRenta).toFixed(2)}) supera el subtotal de la compra (${subtotal.toFixed(2)}).`, 400, 'RET_BASE_RENTA');
  }
  if (baseIva > cents(iva)) {
    throw new HttpError(
      iva > 0
        ? `La base de IVA (${money(baseIva).toFixed(2)}) supera el IVA de la compra (${iva.toFixed(2)}).`
        : 'La compra no tiene IVA: no se puede retener IVA.',
      400,
      'RET_BASE_IVA'
    );
  }
  return lineas;
}

export function withholdingTotals(lineas: RetencionLinea[]) {
  const renta = lineas.filter((l) => l.impuesto === '1').reduce((s, l) => s + cents(l.valorRetenido), 0);
  const ivaRet = lineas.filter((l) => l.impuesto === '2').reduce((s, l) => s + cents(l.valorRetenido), 0);
  return { totalRenta: money(renta), totalIva: money(ivaRet), total: money(renta + ivaRet) };
}

/**
 * Saldo por pagar de una compra en centavos: total − pagos − retención autorizada.
 * Todas las rutas de cuentas por pagar deben usar esta función.
 */
export function purchaseBalanceCents(compra: Record<string, any>) {
  return Math.max(cents(compra.total) - cents(compra.pagosTotal) - cents(compra.retencionesTotal), 0);
}

/** Número de factura del proveedor en 15 dígitos (001001000000123). */
export function supplierDocumentDigits(numero: unknown) {
  const raw = clean(numero);
  const partes = raw.match(/^(\d{1,3})-(\d{1,3})-(\d{1,9})$/);
  if (partes) return `${partes[1].padStart(3, '0')}${partes[2].padStart(3, '0')}${partes[3].padStart(9, '0')}`;
  const digits = raw.replace(/\D/g, '');
  return digits.length === 15 ? digits : null;
}

/** Comprueba que la compra pueda sustentar una retención. */
export function assertPurchaseWithholdable(compra: Record<string, any> | undefined) {
  if (!compra) throw new HttpError('Compra no encontrada.', 404, 'RET_COMPRA');
  if (isOpeningDocument(compra)) throw new HttpError(OPENING_DOC_BLOCKED, 400, 'APERTURA_BLOQUEADA');
  if (clean(compra.estado).toLowerCase().includes('anulad')) {
    throw new HttpError('No se puede retener sobre una compra anulada.', 400, 'RET_COMPRA_ANULADA');
  }
  if (!supplierDocumentDigits(compra.numeroDocumento)) {
    throw new HttpError(
      'La compra necesita el número de factura del proveedor con formato 001-001-000000123.',
      400,
      'RET_NUM_DOC'
    );
  }
  const ruc = clean(compra.proveedorRuc);
  if (!/^\d{10}(\d{3})?$/.test(ruc)) {
    throw new HttpError('El proveedor necesita RUC o cédula válidos para emitir la retención.', 400, 'RET_PROVEEDOR');
  }
}

/** Valida el número de autorización de la factura del proveedor (10, 37 o 49 dígitos). */
export function normalizeSupplierAuthorization(value: unknown) {
  const digits = clean(value).replace(/\s/g, '');
  if (!/^(\d{10}|\d{37}|\d{49})$/.test(digits)) {
    throw new HttpError(
      'Ingresa el número de autorización de la factura del proveedor (la clave de acceso de 49 dígitos, o 10 si es preimpresa).',
      400,
      'RET_AUTORIZACION'
    );
  }
  return digits;
}

/** El SRI exige emitir la retención dentro de los 5 días desde que se recibe la factura. */
export function daysAfterPurchase(fechaCompra: string, fechaRetencion: string) {
  const a = Date.parse(`${fechaCompra.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${fechaRetencion.slice(0, 10)}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/** Sustento tributario que corresponde a la compra (O-15): inventario, activo fijo o gasto, con o sin IVA. */
export function suggestedSustento(compra: { tipoCompra?: unknown; iva?: unknown }) {
  const conIva = Number(compra.iva ?? 0) > 0;
  if (compra.tipoCompra === 'gasto') return conIva ? '01' : '02';
  if (compra.tipoCompra === 'activo') return conIva ? '03' : '04';
  return conIva ? '06' : '07';
}
