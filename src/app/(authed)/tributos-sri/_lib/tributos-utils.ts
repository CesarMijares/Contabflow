import type { Form104Purchase, Form104Sale } from '@/lib/form104';

export type FirestoreAccount = {
  id: string;
  code: string;
  name: string;
  type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  isActive: boolean;
  acceptsEntries?: boolean;
  parentId?: string | null;
};

export type TaxConfig = {
  iva?: number;
  retencion_bienes?: number;
  retencion_servicios?: number;
  retencion_honorarios?: number;
  impuesto_renta_sociedades?: number;
  isd?: number;
  ice_referencial?: number;
};

export type AtsTransaction = {
  id: string;
  tipo: 'compra' | 'venta';
  comprobante: string;
  ruc: string;
  numero: string;
  base15: number;
  base0: number;
  iva: number;
  retIrPct: number;
  retIvaPct: number;
  sustento: string;
};

export type IVAFormState = {
  mes: string;
  anio: number;
  tarifaIva: number;
  ventas15: number;
  ventas0: number;
  exportaciones: number;
  notasCreditoEmitidas: number;
  compras15: number;
  compras0: number;
  notasCreditoRecibidas: number;
  creditoAnterior: number;
  retIvaRecibidas: number;
  /** 606: saldo crédito mes anterior por retenciones. */
  saldoRetencionesAnterior: number;
  /** 483: impuesto a liquidar del mes anterior (485 anterior). */
  impuestoLiquidarMesAnterior: number;
  /** Liquidar también el IVA de ventas a crédito este mes (484 = 482). */
  liquidarCredito: boolean;
  /** Retenciones de IVA efectuadas 721-731 y ajustes 800/802. */
  retEfectuada10: number;
  retEfectuada20: number;
  retEfectuada30: number;
  retEfectuada50: number;
  retEfectuada70: number;
  retEfectuada100: number;
  cas800: number;
  cas802: number;
};

export type MonthlyIvaSummary = {
  ventas15: number;
  ventas0: number;
  compras15: number;
  compras0: number;
  notasCreditoEmitidas: number;
  notasCreditoRecibidas: number;
  notasDebitoEmitidas: number;
  notasDebitoRecibidas: number;
  facturasCount: number;
  facturasNoAutorizadas?: number;
  comprobantesAnulados?: number;
  ventasNoAutorizadas?: number;
  comprasCount: number;
  notasCreditoCount: number;
  notasDebitoCount: number;
};

export type Monthly104Source = {
  ventas: Form104Sale[];
  compras: Form104Purchase[];
};

export type Monthly104SourceDetail = {
  id: string;
  type: 'compra' | 'factura' | 'notaCredito' | 'notaDebito';
  document: string;
  thirdParty: string;
  date: string;
  base15: number;
  base0: number;
  iva: number;
  status: string;
  href: string;
};

export type AnticipoIRState = {
  anio: number;
  activos: number;
  patrimonio: number;
  ingresos: number;
  costos: number;
  retencionesAnteriores: number;
  exoneraciones: number;
  utilidadAntesIr: number;
  tasaIr: number;
};

export type Form102State = {
  anio: number;
  gastosPersonales: number;
  gastosPersonalesVivienda: number;
  gastosPersonalesSalud: number;
  gastosPersonalesEducacion: number;
  gastosPersonalesAlimentacion: number;
  gastosPersonalesVestimenta: number;
  gastosPersonalesTurismo: number;
  cargasFamiliares: number;
  aplicaDiscapacidadEnfermedad: boolean;
  aplicaTituloPersonalDiscapacidadEnfermedad: boolean;
  aplicaGalapagos: boolean;
  canastaBasicaFamiliar: number;
  rebajaGastosPersonalesManual: number;
  ingresosRelacionDependencia: number;
  ingresosNoRegistrados: number;
  ingresosExentos: number;
  deduccionesAdicionales: number;
  anticipoPagado: number;
  retencionesFuente: number;
  retencionesRelacionDependencia: number;
  creditoTributarioAniosAnteriores: number;
  creditoISD: number;
  rimpe: number;
  impuestoUnico: number;
  aportesIessRelacionDependencia: number;
  gastosNoDeduciblesExterior: number;
  otrasDeduccionesExoneraciones: number;
  exoneracion: number;
  pagoPrevio: number;
  interesMora: number;
  multa: number;
};

export type Form102SourceDetail = {
  code: string;
  name: string;
  type: FirestoreAccount['type'];
  financialGroup: string;
  amount: number;
  target: string;
  targetLabel?: string;
  casilleros?: string[];
  entryIds?: string[];
  lineCount?: number;
  sourceKind?: 'contable' | 'manual';
};

export type StoredForm102Declaration = {
  id?: string;
  formCode?: string;
  formName?: string;
  periodYear?: number;
  periodLabel?: string;
  status?: string;
  source?: string;
  esValida?: boolean | null;
  updatedAt?: unknown;
};

export type TaxGroupKey = 'activo-corriente' | 'pasivo-corriente' | 'gastos-tributarios';

export type TaxAccountSuggestion = {
  key: string;
  code: string;
  name: string;
  group: TaxGroupKey;
  type: 'activo' | 'pasivo' | 'gasto';
  naturaleza: 'deudora' | 'acreedora';
  description: string;
  matches: string[][];
};

export const monthOptions = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export const form102CanastaByYear: Record<number, number> = {
  2025: 798.31,
  2026: 821.8,
};

export const defaultIvaState = (ivaRate: number): IVAFormState => ({
  mes: monthOptions[new Date().getMonth()] ?? 'Enero',
  anio: new Date().getFullYear(),
  tarifaIva: ivaRate,
  ventas15: 0,
  ventas0: 0,
  exportaciones: 0,
  notasCreditoEmitidas: 0,
  compras15: 0,
  compras0: 0,
  notasCreditoRecibidas: 0,
  creditoAnterior: 0,
  retIvaRecibidas: 0,
  saldoRetencionesAnterior: 0,
  impuestoLiquidarMesAnterior: 0,
  liquidarCredito: false,
  retEfectuada10: 0,
  retEfectuada20: 0,
  retEfectuada30: 0,
  retEfectuada50: 0,
  retEfectuada70: 0,
  retEfectuada100: 0,
  cas800: 0,
  cas802: 0,
});

export const defaultAnticipoState = (tasaIr: number): AnticipoIRState => ({
  anio: new Date().getFullYear(),
  activos: 0,
  patrimonio: 0,
  ingresos: 0,
  costos: 0,
  retencionesAnteriores: 0,
  exoneraciones: 0,
  utilidadAntesIr: 0,
  tasaIr,
});

export const defaultForm102State = (): Form102State => ({
  anio: new Date().getFullYear() - 1,
  gastosPersonales: 0,
  gastosPersonalesVivienda: 0,
  gastosPersonalesSalud: 0,
  gastosPersonalesEducacion: 0,
  gastosPersonalesAlimentacion: 0,
  gastosPersonalesVestimenta: 0,
  gastosPersonalesTurismo: 0,
  cargasFamiliares: 0,
  aplicaDiscapacidadEnfermedad: false,
  aplicaTituloPersonalDiscapacidadEnfermedad: false,
  aplicaGalapagos: false,
  canastaBasicaFamiliar: form102CanastaByYear[new Date().getFullYear() - 1] ?? 798.31,
  rebajaGastosPersonalesManual: 0,
  ingresosRelacionDependencia: 0,
  ingresosNoRegistrados: 0,
  ingresosExentos: 0,
  deduccionesAdicionales: 0,
  anticipoPagado: 0,
  retencionesFuente: 0,
  retencionesRelacionDependencia: 0,
  creditoTributarioAniosAnteriores: 0,
  creditoISD: 0,
  rimpe: 0,
  impuestoUnico: 0,
  aportesIessRelacionDependencia: 0,
  gastosNoDeduciblesExterior: 0,
  otrasDeduccionesExoneraciones: 0,
  exoneracion: 0,
  pagoPrevio: 0,
  interesMora: 0,
  multa: 0,
});

export const hierarchySuggestionMap: Record<
  TaxGroupKey,
  {
    label: string;
    type: 'activo' | 'pasivo' | 'gasto';
    naturaleza: 'deudora' | 'acreedora';
    rootType: FirestoreAccount['type'];
    rootFallbackCode: string;
    preferredTerms: string[][];
    groupName: string;
    startCode: number;
  }
> = {
  'activo-corriente': {
    label: 'Activo corriente',
    type: 'activo',
    naturaleza: 'deudora',
    rootType: 'ASSET',
    rootFallbackCode: '1000',
    preferredTerms: [
      ['activo', 'corriente'],
      ['tributario', 'activo'],
    ],
    groupName: 'Activo Corriente Tributario',
    startCode: 1300,
  },
  'pasivo-corriente': {
    label: 'Pasivo corriente',
    type: 'pasivo',
    naturaleza: 'acreedora',
    rootType: 'LIABILITY',
    rootFallbackCode: '2000',
    preferredTerms: [
      ['pasivo', 'corriente'],
      ['tributario', 'pasivo'],
    ],
    groupName: 'Pasivo Corriente Tributario',
    startCode: 2200,
  },
  'gastos-tributarios': {
    label: 'Gastos tributarios',
    type: 'gasto',
    naturaleza: 'deudora',
    rootType: 'EXPENSE',
    rootFallbackCode: '5000',
    preferredTerms: [['gastos', 'tributarios'], ['tributario']],
    groupName: 'Gastos Tributarios',
    startCode: 5100,
  },
};

export const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export const formatMoney = (value: number) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
  }).format(value);

export const parseNumber = (value: string) => {
  const next = Number(value);
  return Number.isFinite(next) ? next : 0;
};

export const findAccount = (
  accounts: FirestoreAccount[],
  options: {
    include: string[];
    exclude?: string[];
    types?: FirestoreAccount['type'][];
    allowGroup?: boolean;
  }
) => {
  const include = options.include.map(normalize);
  const exclude = (options.exclude ?? []).map(normalize);

  return (
    accounts.find((account) => {
      const haystack = normalize(`${account.code} ${account.name} ${account.type}`);
      const includesAll = include.every((term) => haystack.includes(term));
      const excludesAny = exclude.some((term) => haystack.includes(term));
      const validType = !options.types || options.types.includes(account.type);
      const validLeaf = options.allowGroup ? true : account.acceptsEntries !== false;
      return includesAll && !excludesAny && validType && account.isActive && validLeaf;
    }) ?? null
  );
};

export const findRootAccountForType = (
  accounts: FirestoreAccount[],
  config: (typeof hierarchySuggestionMap)[TaxGroupKey]
) => {
  const exactCode = accounts.find((account) => account.code === config.rootFallbackCode);
  if (exactCode) return exactCode;

  return (
    accounts
      .filter(
        (account) =>
          account.type === config.rootType &&
          (!account.parentId || account.code.endsWith('000'))
      )
      .sort((a, b) => a.code.localeCompare(b.code))[0] ?? null
  );
};

export const findHierarchyGroupAccount = (accounts: FirestoreAccount[], groupKey: TaxGroupKey) => {
  const config = hierarchySuggestionMap[groupKey];

  for (const terms of config.preferredTerms) {
    const match =
      accounts.find((account) => {
        const haystack = normalize(`${account.code} ${account.name} ${account.type}`);
        const includesAll = terms.every((term) => haystack.includes(normalize(term)));

        return (
          includesAll &&
          account.type === config.rootType &&
          account.isActive &&
          account.acceptsEntries === false
        );
      }) ?? null;

    if (match) return match;
  }

  return null;
};

export const nextAvailableGroupCode = (
  accounts: FirestoreAccount[],
  config: (typeof hierarchySuggestionMap)[TaxGroupKey]
) => {
  const usedCodes = new Set(
    accounts
      .map((account) => Number(account.code))
      .filter((code) => Number.isFinite(code))
  );

  let candidate = config.startCode;
  while (usedCodes.has(candidate)) {
    candidate += 100;
  }
  return String(candidate);
};

export const nextAvailableChildCode = (accounts: FirestoreAccount[], parentCode: string) => {
  const parentNumeric = Number(parentCode);
  if (!Number.isFinite(parentNumeric)) return `${parentCode}-01`;

  const siblingCodes = accounts
    .filter((account) => account.parentId === parentCode)
    .map((account) => Number(account.code))
    .filter((code) => Number.isFinite(code) && code > parentNumeric)
    .sort((a, b) => a - b);

  const next = siblingCodes.length > 0 ? siblingCodes[siblingCodes.length - 1] + 1 : parentNumeric + 1;
  return String(next);
};

export const buildCsv = (rows: AtsTransaction[]) => {
  const header = [
    'tipo',
    'comprobante',
    'ruc',
    'numero',
    'base_15',
    'base_0',
    'iva',
    'ret_ir_pct',
    'ret_iva_pct',
    'sustento',
  ];

  return [
    header.join(','),
    ...rows.map((row) =>
      [
        row.tipo,
        row.comprobante,
        row.ruc,
        row.numero,
        row.base15.toFixed(2),
        row.base0.toFixed(2),
        row.iva.toFixed(2),
        row.retIrPct.toFixed(2),
        row.retIvaPct.toFixed(2),
        row.sustento,
      ].join(',')
    ),
  ].join('\n');
};

export const buildTxt = (rows: AtsTransaction[]) =>
  rows
    .map((row) =>
      [
        row.tipo.toUpperCase(),
        row.comprobante,
        row.ruc,
        row.numero,
        row.base15.toFixed(2),
        row.base0.toFixed(2),
        row.iva.toFixed(2),
        row.retIrPct.toFixed(2),
        row.retIvaPct.toFixed(2),
        row.sustento,
      ].join('|')
    )
    .join('\n');

export function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function filenameFromDisposition(disposition: string | null, fallback: string) {
  if (!disposition) return fallback;
  const utfMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utfMatch?.[1]) return decodeURIComponent(utfMatch[1].replace(/"/g, ''));
  const quotedMatch = disposition.match(/filename="([^"]+)"/i);
  if (quotedMatch?.[1]) return quotedMatch[1];
  const plainMatch = disposition.match(/filename=([^;]+)/i);
  return plainMatch?.[1]?.trim() || fallback;
}
