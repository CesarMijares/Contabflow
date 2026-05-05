'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  BookCheck,  Download,  Landmark,
  Plus,} from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { SriFormCenter } from './_components/sri-form-center';
import { useAuth } from '@/contexts/auth-context';
import { useDoc, useCollection, useFirebase, useMemoFirebase } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { saveJournalDraft } from '@/services/accounting-service';
import { calcularFormulario104, type Form104Purchase, type Form104Sale } from '@/lib/form104';

type FirestoreAccount = {
  id: string;
  code: string;
  name: string;
  type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  isActive: boolean;
  acceptsEntries?: boolean;
  parentId?: string | null;
};

type TaxConfig = {
  iva?: number;
  retencion_bienes?: number;
  retencion_servicios?: number;
  retencion_honorarios?: number;
  impuesto_renta_sociedades?: number;
  isd?: number;
  ice_referencial?: number;
};

type JournalLineDraft = {
  accountId: string;
  accountCode: string;
  accountName: string;
  debe: number;
  haber: number;
};

type AtsTransaction = {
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

type IVAFormState = {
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
};

type MonthlyIvaSummary = {
  ventas15: number;
  ventas0: number;
  compras15: number;
  compras0: number;
  notasCreditoEmitidas: number;
  notasCreditoRecibidas: number;
  facturasCount: number;
  comprasCount: number;
  notasCreditoCount: number;
};

type Monthly104Source = {
  ventas: Form104Sale[];
  compras: Form104Purchase[];
};

type AnticipoIRState = {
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

type TaxGroupKey = 'activo-corriente' | 'pasivo-corriente' | 'gastos-tributarios';

type TaxAccountSuggestion = {
  key: string;
  code: string;
  name: string;
  group: TaxGroupKey;
  type: 'activo' | 'pasivo' | 'gasto';
  naturaleza: 'deudora' | 'acreedora';
  description: string;
  matches: string[][];
};

const monthOptions = [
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

const defaultIvaState = (ivaRate: number): IVAFormState => ({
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
});

const defaultAnticipoState = (tasaIr: number): AnticipoIRState => ({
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

const hierarchySuggestionMap: Record<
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

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const formatMoney = (value: number) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
  }).format(value);

const parseNumber = (value: string) => {
  const next = Number(value);
  return Number.isFinite(next) ? next : 0;
};

const numberValue = (value: unknown) => {
  const next = Number(value ?? 0);
  return Number.isFinite(next) ? next : 0;
};

const readTimestampLike = (value: any) => {
  if (!value) return null;
  if (typeof value === 'string') return value.slice(0, 10);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value.toDate === 'function') {
    return value.toDate().toISOString().slice(0, 10);
  }
  return null;
};

const isDateInPeriod = (value: any, year: number, monthNumber: number) => {
  const normalized = readTimestampLike(value);
  if (!normalized) return false;
  const [rawYear, rawMonth] = normalized.split('-').map(Number);
  return rawYear === year && rawMonth === monthNumber;
};

const isCancelledDocument = (data: any) => {
  const status = normalize(
    [
      data.estado,
      data.estadoPago,
      data.estadoSRI,
      data.status,
      data.accountingStatus,
    ]
      .filter(Boolean)
      .join(' ')
  );

  return status.includes('anulad') || status.includes('cancel');
};

const itemTaxRate = (item: any, fallbackRate: number) => {
  const rate =
    item.ivaPorcentaje ??
    item.tarifaIva ??
    item.iva ??
    item.taxRate ??
    item.porcentajeIva ??
    fallbackRate;

  return numberValue(rate);
};

const normalizeIvaTariff104 = (rate: number): '0' | '5' | '15' => {
  if (rate <= 0) return '0';
  if (Math.abs(rate - 5) < 0.01) return '5';
  return '15';
};

const itemBaseAmount = (item: any, fallbackRate: number) => {
  const quantity = numberValue(item.cantidad ?? item.quantity);
  const unitPrice = numberValue(item.precioUnitario ?? item.precioCompra ?? item.price);
  const discount = numberValue(item.descuento ?? item.discount);

  if (quantity > 0 && unitPrice >= 0) {
    return Math.max(quantity * unitPrice * (1 - discount / 100), 0);
  }

  const directSubtotal = item.subtotal ?? item.baseImponible ?? item.base;
  if (directSubtotal != null) return Math.max(numberValue(directSubtotal), 0);

  const total = numberValue(item.total);
  const rate = itemTaxRate(item, fallbackRate);
  return rate > 0 ? total / (1 + rate / 100) : total;
};

const splitTaxableAndZeroBases = (data: any, fallbackRate: number) => {
  const items: any[] = Array.isArray(data.items) ? data.items : [];

  if (items.length === 0) {
    const subtotal = numberValue(data.subtotal ?? data.baseImponible);
    const iva = numberValue(data.iva ?? data.ivaTotal);
    return iva > 0
      ? { taxable: subtotal, zero: 0 }
      : { taxable: 0, zero: subtotal };
  }

  return items.reduce<{ taxable: number; zero: number }>(
    (summary, item: any) => {
      const base = itemBaseAmount(item, fallbackRate);
      const rate = itemTaxRate(item, fallbackRate);
      if (rate > 0) {
        summary.taxable += base;
      } else {
        summary.zero += base;
      }
      return summary;
    },
    { taxable: 0, zero: 0 }
  );
};

const makeLine = (
  account: FirestoreAccount | null,
  debe: number,
  haber: number
): JournalLineDraft => ({
  accountId: account?.id ?? '',
  accountCode: account?.code ?? '',
  accountName: account?.name ?? '',
  debe,
  haber,
});

const findAccount = (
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

const findRootAccountForType = (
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

const findHierarchyGroupAccount = (accounts: FirestoreAccount[], groupKey: TaxGroupKey) => {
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

const nextAvailableGroupCode = (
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

const nextAvailableChildCode = (accounts: FirestoreAccount[], parentCode: string) => {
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

const buildCsv = (rows: AtsTransaction[]) => {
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

const buildTxt = (rows: AtsTransaction[]) =>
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

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function TributosSriPage() {
  const { userProfile, user } = useAuth();
  const { firestore } = useFirebase();
  const { toast } = useToast();
  const companyId = userProfile?.activeCompanyId;

  const accountsQuery = useMemoFirebase(() => {
    if (!firestore || !companyId) return null;
    return query(
      collection(firestore, 'companies', companyId, 'chart_of_accounts'),
      orderBy('code')
    );
  }, [firestore, companyId]);

  const impuestosDocRef = useMemoFirebase(() => {
    if (!firestore || !companyId) return null;
    return doc(firestore, 'companies', companyId, 'config', 'impuestos');
  }, [firestore, companyId]);

  const { data: accounts } = useCollection<FirestoreAccount>(accountsQuery);
  const { data: impuestosConfig } = useDoc<TaxConfig>(impuestosDocRef);

  const ivaRate = impuestosConfig?.iva ?? 15;
  const tasaIrBase = impuestosConfig?.impuesto_renta_sociedades ?? 25;

  const [ivaForm, setIvaForm] = useState<IVAFormState>(() => defaultIvaState(15));
  const [anticipoForm, setAnticipoForm] = useState<AnticipoIRState>(() =>
    defaultAnticipoState(25)
  );
  const [saving104, setSaving104] = useState(false);
  const [saving104Declaration, setSaving104Declaration] = useState(false);
  const [loading104Data, setLoading104Data] = useState(false);
  const [monthlyIvaSummary, setMonthlyIvaSummary] = useState<MonthlyIvaSummary>({
    ventas15: 0,
    ventas0: 0,
    compras15: 0,
    compras0: 0,
    notasCreditoEmitidas: 0,
    notasCreditoRecibidas: 0,
    facturasCount: 0,
    comprasCount: 0,
    notasCreditoCount: 0,
  });
  const [monthly104Source, setMonthly104Source] = useState<Monthly104Source>({
    ventas: [],
    compras: [],
  });
  const [savingAnticipo, setSavingAnticipo] = useState(false);
  const [creatingAccounts, setCreatingAccounts] = useState(false);
  const [atsRows, setAtsRows] = useState<AtsTransaction[]>([]);
  const [atsDraft, setAtsDraft] = useState<Omit<AtsTransaction, 'id'>>({
    tipo: 'compra',
    comprobante: '01 - Factura',
    ruc: '',
    numero: '',
    base15: 0,
    base0: 0,
    iva: 0,
    retIrPct: 0,
    retIvaPct: 0,
    sustento: '01 - Credito tributario IVA',
  });

  useEffect(() => {
    setIvaForm((current) => ({ ...current, tarifaIva: ivaRate }));
  }, [ivaRate]);

  useEffect(() => {
    setAnticipoForm((current) => ({ ...current, tasaIr: tasaIrBase }));
  }, [tasaIrBase]);

  const loadMonthlyIvaData = useCallback(async () => {
    if (!firestore || !companyId) return;

    const monthNumber = monthOptions.indexOf(ivaForm.mes) + 1;
    if (monthNumber <= 0 || !ivaForm.anio) return;

    setLoading104Data(true);
    try {
      const [comprasSnap, facturasSnap, notasCreditoSnap] = await Promise.all([
        getDocs(collection(firestore, 'companies', companyId, 'compras')),
        getDocs(collection(firestore, 'companies', companyId, 'facturas')),
        getDocs(collection(firestore, 'companies', companyId, 'notasCredito')),
      ]);

      const summary: MonthlyIvaSummary = {
        ventas15: 0,
        ventas0: 0,
        compras15: 0,
        compras0: 0,
        notasCreditoEmitidas: 0,
        notasCreditoRecibidas: 0,
        facturasCount: 0,
        comprasCount: 0,
        notasCreditoCount: 0,
      };
      const source: Monthly104Source = { ventas: [], compras: [] };

      comprasSnap.docs.forEach((item) => {
        const data = item.data();
        if (!isDateInPeriod(data.fecha ?? data.fechaCompra ?? data.createdAt, ivaForm.anio, monthNumber)) {
          return;
        }
        if (isCancelledDocument(data)) return;

        const bases = splitTaxableAndZeroBases(data, ivaForm.tarifaIva);
        summary.compras15 += bases.taxable;
        summary.compras0 += bases.zero;
        summary.comprasCount += 1;

        if (Array.isArray(data.items) && data.items.length > 0) {
          data.items.forEach((line: any) => {
            const rate = itemTaxRate(line, ivaForm.tarifaIva);
            const purchaseType = ['local', 'activoFijo', 'importacion', 'sinDerecho', 'rise'].includes(String(line.tipoAdquisicion || line.tipo))
              ? line.tipoAdquisicion || line.tipo
              : 'local';
            source.compras.push({
              base: itemBaseAmount(line, ivaForm.tarifaIva),
              tarifa: normalizeIvaTariff104(rate),
              tipo: purchaseType,
              sinDerecho: Boolean(line.sinDerecho),
            });
          });
        } else {
          if (bases.taxable > 0) source.compras.push({ base: bases.taxable, tarifa: '15', tipo: 'local' });
          if (bases.zero > 0) source.compras.push({ base: bases.zero, tarifa: '0', tipo: 'local' });
        }
      });

      facturasSnap.docs.forEach((item) => {
        const data = item.data();
        if (
          !isDateInPeriod(
            data.fechaEmision ?? data.fecha ?? data.createdAt,
            ivaForm.anio,
            monthNumber
          )
        ) {
          return;
        }
        if (isCancelledDocument(data)) return;

        const bases = splitTaxableAndZeroBases(data, ivaForm.tarifaIva);
        summary.ventas15 += bases.taxable;
        summary.ventas0 += bases.zero;
        summary.facturasCount += 1;

        const isCredit = normalize(String(data.estadoPago ?? data.formaPago ?? '')).includes('pendiente');
        if (Array.isArray(data.items) && data.items.length > 0) {
          data.items.forEach((line: any) => {
            const rate = itemTaxRate(line, ivaForm.tarifaIva);
            source.ventas.push({
              base: itemBaseAmount(line, ivaForm.tarifaIva),
              tarifa: normalizeIvaTariff104(rate),
              esCredito: isCredit,
            });
          });
        } else {
          if (bases.taxable > 0) source.ventas.push({ base: bases.taxable, tarifa: '15', esCredito: isCredit });
          if (bases.zero > 0) source.ventas.push({ base: bases.zero, tarifa: '0', esCredito: isCredit });
        }
      });

      notasCreditoSnap.docs.forEach((item) => {
        const data = item.data();
        if (!isDateInPeriod(data.fecha ?? data.createdAt, ivaForm.anio, monthNumber)) {
          return;
        }
        if (isCancelledDocument(data)) return;

        const bases = splitTaxableAndZeroBases(data, ivaForm.tarifaIva);
        const haystack = normalize(
          [
            data.tipo,
            data.modulo,
            data.origen,
            data.proveedorId ? 'proveedor compra recibida' : '',
            data.clienteId ? 'cliente venta emitida' : '',
          ]
            .filter(Boolean)
            .join(' ')
        );
        const isPurchaseCreditNote =
          haystack.includes('compra') ||
          haystack.includes('proveedor') ||
          haystack.includes('recibida');

        if (isPurchaseCreditNote) {
          summary.notasCreditoRecibidas += bases.taxable;
          if (bases.taxable > 0) {
            source.compras.push({
              base: 0,
              tarifa: normalizeIvaTariff104(ivaForm.tarifaIva),
              tipo: 'local',
              notaCredito: bases.taxable,
            });
          }
        } else {
          summary.notasCreditoEmitidas += bases.taxable;
          if (bases.taxable > 0) {
            source.ventas.push({
              base: 0,
              tarifa: normalizeIvaTariff104(ivaForm.tarifaIva),
              notaCredito: bases.taxable,
            });
          }
        }
        summary.notasCreditoCount += 1;
      });

      setMonthlyIvaSummary(summary);
      setMonthly104Source(source);
      setIvaForm((current) => ({
        ...current,
        ventas15: ivaSafe(summary.ventas15),
        ventas0: ivaSafe(summary.ventas0),
        compras15: ivaSafe(summary.compras15),
        compras0: ivaSafe(summary.compras0),
        notasCreditoEmitidas: ivaSafe(summary.notasCreditoEmitidas),
        notasCreditoRecibidas: ivaSafe(summary.notasCreditoRecibidas),
      }));
    } catch (error) {
      console.error('Error cargando datos automaticos del 104:', error);
      toast({
        variant: 'destructive',
        title: 'No se pudo calcular el IVA mensual',
        description: 'Revisa permisos de compras, facturas y notas de credito para la empresa activa.',
      });
    } finally {
      setLoading104Data(false);
    }
  }, [companyId, firestore, ivaForm.anio, ivaForm.mes, ivaForm.tarifaIva, toast]);

  useEffect(() => {
    void loadMonthlyIvaData();
  }, [loadMonthlyIvaData]);

  const taxAccountSuggestions = useMemo<TaxAccountSuggestion[]>(
      () => [
      {
        key: 'iva-compras',
        code: '1103',
        name: 'IVA en Compras',
        group: 'activo-corriente',
        type: 'activo',
        naturaleza: 'deudora',
        description: 'Crédito tributario de IVA por compras locales e importaciones.',
        matches: [['iva', 'compras'], ['credito', 'tributario', 'iva']],
      },
      {
        key: 'retencion-ir-cobrar',
        code: '1104',
        name: 'Retención IR por Cobrar',
        group: 'activo-corriente',
        type: 'activo',
        naturaleza: 'deudora',
        description: 'Crédito tributario por retenciones de impuesto a la renta recibidas.',
        matches: [['retencion', 'ir', 'cobrar']],
      },
      {
        key: 'retencion-iva-cobrar',
        code: '1105',
        name: 'Retención IVA por Cobrar',
        group: 'activo-corriente',
        type: 'activo',
        naturaleza: 'deudora',
        description: 'Crédito tributario por retenciones de IVA recibidas.',
        matches: [['retencion', 'iva', 'cobrar']],
      },
      {
        key: 'anticipo-ir',
        code: '1106',
        name: 'Anticipo IR Pagado',
        group: 'activo-corriente',
        type: 'activo',
        naturaleza: 'deudora',
        description: 'Anticipos pagados de impuesto a la renta pendientes de aplicar.',
        matches: [['anticipo', 'renta'], ['anticipo', 'ir']],
      },
      {
        key: 'credito-renta',
        code: '1107',
        name: 'Crédito Tributario IR',
        group: 'activo-corriente',
        type: 'activo',
        naturaleza: 'deudora',
        description: 'Saldo a favor o crédito tributario relacionado con impuesto a la renta.',
        matches: [['credito', 'tributario', 'renta']],
      },
      {
        key: 'iva-ventas',
        code: '2102',
        name: 'IVA en Ventas',
        group: 'pasivo-corriente',
        type: 'pasivo',
        naturaleza: 'acreedora',
        description: 'IVA cobrado en ventas gravadas.',
        matches: [['iva', 'ventas'], ['iva', 'cobrado']],
      },
      {
        key: 'iva-pagar',
        code: '2103',
        name: 'IVA por Pagar al SRI',
        group: 'pasivo-corriente',
        type: 'pasivo',
        naturaleza: 'acreedora',
        description: 'Saldo neto de IVA pendiente de pago al SRI.',
        matches: [['iva', 'pagar']],
      },
      {
        key: 'retencion-ir-pagar',
        code: '2104',
        name: 'Retención IR por Pagar',
        group: 'pasivo-corriente',
        type: 'pasivo',
        naturaleza: 'acreedora',
        description: 'Retenciones de impuesto a la renta por enterar al SRI.',
        matches: [['retencion', 'ir', 'pagar']],
      },
      {
        key: 'retencion-iva-pagar',
        code: '2105',
        name: 'Retención IVA por Pagar',
        group: 'pasivo-corriente',
        type: 'pasivo',
        naturaleza: 'acreedora',
        description: 'Retenciones de IVA practicadas a terceros.',
        matches: [['retencion', 'iva', 'pagar']],
      },
      {
        key: 'renta-pagar',
        code: '2106',
        name: 'Impuesto a la Renta por Pagar',
        group: 'pasivo-corriente',
        type: 'pasivo',
        naturaleza: 'acreedora',
        description: 'Obligación por impuesto a la renta causado.',
        matches: [['renta', 'pagar']],
      },
      {
        key: 'gasto-renta',
        code: '5102',
        name: 'Gasto Impuesto a la Renta',
        group: 'gastos-tributarios',
        type: 'gasto',
        naturaleza: 'deudora',
        description: 'Reconocimiento del gasto por impuesto a la renta.',
        matches: [['impuesto', 'renta']],
      },
      {
        key: 'gasto-isd',
        code: '5103',
        name: 'Gasto ISD',
        group: 'gastos-tributarios',
        type: 'gasto',
        naturaleza: 'deudora',
        description: 'Impuesto a la salida de divisas asociado a pagos al exterior.',
        matches: [['isd']],
      },
      {
        key: 'ice-pagado',
        code: '5104',
        name: 'ICE Pagado',
        group: 'gastos-tributarios',
        type: 'gasto',
        naturaleza: 'deudora',
        description: 'ICE incorporado al costo o gasto del bien gravado.',
        matches: [['ice']],
      },
    ],
    []
  );

  const missingTaxAccounts = useMemo(() => {
    if (!accounts) return [];

    return taxAccountSuggestions.filter((suggestion) => {
      const matched = suggestion.matches.some((terms) =>
        Boolean(findAccount(accounts, { include: terms as string[] }))
      );
      return !matched;
    });
  }, [accounts, taxAccountSuggestions]);

  const createSuggestedTaxAccounts = async () => {
    if (!companyId || !user) {
      toast({
        variant: 'destructive',
        title: 'Empresa no disponible',
        description: 'Necesitas una empresa activa y una sesión válida para crear cuentas.',
      });
      return;
    }

      if (missingTaxAccounts.length === 0) {
        toast({
          title: 'Plan completo',
          description:
            'No faltan cuentas tributarias sugeridas y la jerarquía base ya está disponible en el plan actual.',
        });
        return;
      }

    setCreatingAccounts(true);

    try {
      const token = await user.getIdToken();
      const workingAccounts = [...(accounts ?? [])];
      const parentByGroup = new Map<TaxGroupKey, string>();

      const missingGroups = Array.from(new Set(missingTaxAccounts.map((account) => account.group)));

      for (const groupKey of missingGroups) {
        let groupAccount = findHierarchyGroupAccount(workingAccounts, groupKey);

        if (!groupAccount) {
          const config = hierarchySuggestionMap[groupKey];
          const rootAccount = findRootAccountForType(workingAccounts, config);
          const groupCode = nextAvailableGroupCode(workingAccounts, config);

          const response = await fetch('/api/plan-cuentas', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              codigo: groupCode,
              nombre: config.groupName,
              tipoCuenta: config.type,
              naturalezaCuenta: config.naturaleza,
              cuentaPadre: rootAccount?.code ?? null,
              nivelCuenta: 'grupo',
              descripcion: `Subgrupo sugerido para cuentas tributarias de ${config.label.toLowerCase()}.`,
              companyId,
            }),
          });

          const result = await response.json();
          if (!response.ok && response.status !== 409) {
            throw new Error(result.error || `No se pudo crear el grupo ${config.groupName}.`);
          }

          groupAccount = {
            id: groupCode,
            code: groupCode,
            name: config.groupName,
            type: config.rootType,
            isActive: true,
            acceptsEntries: false,
            parentId: rootAccount?.code ?? null,
          };

          workingAccounts.push(groupAccount);
        }

        parentByGroup.set(groupKey, groupAccount.code);
      }

      for (const account of missingTaxAccounts) {
        const parentCode = parentByGroup.get(account.group) ?? null;
        const nextCode = parentCode
          ? nextAvailableChildCode(workingAccounts, parentCode)
          : account.code;

        const response = await fetch('/api/plan-cuentas', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            codigo: nextCode,
            nombre: account.name,
            tipoCuenta: account.type,
            naturalezaCuenta: account.naturaleza,
            cuentaPadre: parentCode,
            nivelCuenta: 'detalle',
            descripcion: account.description,
            companyId,
          }),
        });

        const result = await response.json();
        if (!response.ok && response.status !== 409) {
          throw new Error(result.error || `No se pudo crear la cuenta ${account.name}.`);
        }

        workingAccounts.push({
          id: nextCode,
          code: nextCode,
          name: account.name,
          type: account.type === 'activo'
            ? 'ASSET'
            : account.type === 'pasivo'
              ? 'LIABILITY'
              : 'EXPENSE',
          isActive: true,
          acceptsEntries: true,
          parentId: parentCode,
        });
      }

        toast({
          title: 'Cuentas tributarias creadas',
          description:
            'Se crearon las cuentas faltantes y se organizaron dentro de los subgrupos tributarios sugeridos del plan de cuentas.',
        });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudieron crear las cuentas sugeridas',
        description: error.message || 'Revisa el plan de cuentas y vuelve a intentar.',
      });
    } finally {
      setCreatingAccounts(false);
    }
  };

  const form104Result = useMemo(() => {
    const ventas =
      monthly104Source.ventas.length > 0
        ? [...monthly104Source.ventas]
        : [
            { base: ivaForm.ventas15, tarifa: '15' as const },
            { base: ivaForm.ventas0, tarifa: '0' as const },
          ].filter((item) => item.base > 0);
    const compras =
      monthly104Source.compras.length > 0
        ? [...monthly104Source.compras]
        : [
            { base: ivaForm.compras15, tarifa: '15' as const, tipo: 'local' as const },
            { base: ivaForm.compras0, tarifa: '0' as const, tipo: 'local' as const },
          ].filter((item) => item.base > 0);

    if (ivaForm.notasCreditoEmitidas > 0) {
      ventas.push({ base: 0, tarifa: '15', notaCredito: ivaForm.notasCreditoEmitidas });
    }

    if (ivaForm.notasCreditoRecibidas > 0) {
      compras.push({
        base: 0,
        tarifa: '15',
        tipo: 'local',
        notaCredito: ivaForm.notasCreditoRecibidas,
      });
    }

    const monthNumber = String(monthOptions.indexOf(ivaForm.mes) + 1).padStart(2, '0');
    return calcularFormulario104({
      facturasVentas: ventas,
      facturasCompras: compras,
      saldoMesAnterior: ivaForm.creditoAnterior,
      retencionesRecibidas: ivaForm.retIvaRecibidas,
      periodo: `${ivaForm.anio}-${monthNumber}`,
    });
  }, [ivaForm, monthly104Source]);

  const ivaResult = useMemo(() => {
    return {
      baseVentas: form104Result.ventas.cas411,
      baseCompras: form104Result.compras.cas510,
      ivaVentas: form104Result.ventas.cas499,
      ivaCompras: form104Result.compras.cas564,
      creditoDisponible:
        form104Result.compras.cas564 + ivaForm.creditoAnterior + ivaForm.retIvaRecibidas,
      ivaPagar: form104Result.resumen.cas902,
      creditoAcumulado: form104Result.resumen.cas615,
    };
  }, [form104Result, ivaForm.creditoAnterior, ivaForm.retIvaRecibidas]);

  const anticipoResult = useMemo(() => {
    const componenteActivos = ivaSafe(anticipoForm.activos * 0.002);
    const componentePatrimonio = ivaSafe(anticipoForm.patrimonio * 0.002);
    const componenteIngresos = ivaSafe(anticipoForm.ingresos * 0.004);
    const componenteCostos = ivaSafe(anticipoForm.costos * 0.004);
    const anticipoBruto = ivaSafe(
      componenteActivos + componentePatrimonio + componenteIngresos + componenteCostos
    );
    const anticipoNeto = Math.max(
      anticipoBruto - anticipoForm.retencionesAnteriores - anticipoForm.exoneraciones,
      0
    );
    const cuota = anticipoNeto / 2;
    const impuestoCausado = Math.max(
      anticipoForm.utilidadAntesIr * (anticipoForm.tasaIr / 100),
      0
    );
    const saldoFinal = impuestoCausado - anticipoNeto - anticipoForm.retencionesAnteriores;

    return {
      componenteActivos,
      componentePatrimonio,
      componenteIngresos,
      componenteCostos,
      anticipoBruto,
      anticipoNeto,
      cuota,
      impuestoCausado,
      saldoFinal,
    };
  }, [anticipoForm]);

  const atsSummary = useMemo(() => {
    return atsRows.reduce(
      (summary, row) => {
        const total = row.base15 + row.base0 + row.iva;
        if (row.tipo === 'compra') {
          summary.compras += total;
        } else {
          summary.ventas += total;
        }
        summary.iva += row.iva;
        summary.retIr += row.base15 * (row.retIrPct / 100);
        summary.retIva += row.iva * (row.retIvaPct / 100);
        return summary;
      },
      { compras: 0, ventas: 0, iva: 0, retIr: 0, retIva: 0 }
    );
  }, [atsRows]);

  const createDraft = async (
    description: string,
    date: string,
    referenceOperationId: string,
    lines: JournalLineDraft[]
  ) => {
    if (!companyId) {
      throw new Error('No hay empresa activa.');
    }

    const validLines = lines.filter(
      (line) => line.accountId && (line.debe > 0 || line.haber > 0)
    );

    if (validLines.length < 2) {
      throw new Error('No se pudieron construir líneas contables válidas para el borrador.');
    }

    return saveJournalDraft({
      companyId,
      date,
      description,
      reference: {
        module: 'tributos-sri',
        operationId: referenceOperationId,
      },
      lines: validLines,
    });
  };

  const handleSaveIvaDeclaration = async () => {
    if (!firestore || !companyId || !user) return;

    const monthNumber = String(monthOptions.indexOf(ivaForm.mes) + 1).padStart(2, '0');
    const declarationId = `104-${ivaForm.anio}-${monthNumber}`;

    setSaving104Declaration(true);
    try {
      await setDoc(
        doc(firestore, 'companies', companyId, 'sri_forms', declarationId),
        {
          companyId,
          formCode: '104',
          formName: 'IVA mensual',
          periodYear: ivaForm.anio,
          periodMonth: Number(monthNumber),
          periodLabel: `${ivaForm.mes} ${ivaForm.anio}`,
          status: 'generated',
          source: 'system',
          esValida: form104Result.esValida,
          validaciones: form104Result.validaciones,
          vencimiento: form104Result.vencimiento,
          resumenEjecutivo: form104Result.resumenEjecutivo,
          casilleros: {
            ventas: form104Result.ventas,
            compras: form104Result.compras,
            resumen: form104Result.resumen,
          },
          values: {
            tarifaIva: ivaForm.tarifaIva,
            ventas15: ivaForm.ventas15,
            ventas0: ivaForm.ventas0,
            exportaciones: ivaForm.exportaciones,
            notasCreditoEmitidas: ivaForm.notasCreditoEmitidas,
            compras15: ivaForm.compras15,
            compras0: ivaForm.compras0,
            notasCreditoRecibidas: ivaForm.notasCreditoRecibidas,
            creditoAnterior: ivaForm.creditoAnterior,
            retIvaRecibidas: ivaForm.retIvaRecibidas,
            ivaVentas: form104Result.ventas.cas499,
            ivaCompras: form104Result.compras.cas564,
            creditoDisponible: ivaResult.creditoDisponible,
            ivaPagar: form104Result.resumen.cas902,
            creditoAcumulado: form104Result.resumen.cas615,
            factorProporcionalidad: form104Result.compras.cas563,
            creditoTributarioSugerido: form104Result.compras.cas564_sugerido,
            ivaNoCredito: form104Result.compras.cas565,
          },
          sourceCounters: {
            facturas: monthlyIvaSummary.facturasCount,
            compras: monthlyIvaSummary.comprasCount,
            notasCredito: monthlyIvaSummary.notasCreditoCount,
          },
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
          createdAt: serverTimestamp(),
          createdBy: user.uid,
        },
        { merge: true }
      );

      toast({
        title: 'Declaracion 104 generada',
        description: `Se guardo el IVA mensual de ${ivaForm.mes} ${ivaForm.anio} con datos reales del sistema.`,
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo guardar la declaracion 104',
        description: error.message || 'Revisa permisos del modulo tributario y vuelve a intentar.',
      });
    } finally {
      setSaving104Declaration(false);
    }
  };

  const handleSaveIvaDrafts = async () => {
    if (!accounts || !companyId) return;
    setSaving104(true);

    try {
      const ivaVentasAccount =
        findAccount(accounts, { include: ['iva', 'ventas'], types: ['LIABILITY'] }) ??
        findAccount(accounts, { include: ['iva', 'cobrado'], types: ['LIABILITY'] });
      const ivaComprasAccount =
        findAccount(accounts, { include: ['iva', 'compras'], types: ['ASSET'] }) ??
        findAccount(accounts, { include: ['credito', 'tributario', 'iva'], types: ['ASSET'] });
      const ivaPagarAccount = findAccount(accounts, {
        include: ['iva', 'pagar'],
        types: ['LIABILITY'],
      });
      const creditoIvaAccount =
        findAccount(accounts, { include: ['credito', 'tributario', 'iva'], types: ['ASSET'] }) ??
        ivaComprasAccount;
      const bancosAccount =
        findAccount(accounts, { include: ['banco'], types: ['ASSET'] }) ??
        findAccount(accounts, { include: ['caja'], types: ['ASSET'] });

      if (!ivaVentasAccount || !ivaComprasAccount) {
        const missing = [
          !ivaVentasAccount && 'IVA en Ventas',
          !ivaComprasAccount && 'IVA en Compras',
        ].filter(Boolean);
        throw new Error(`Faltan cuentas base para el 104: ${missing.join(', ')}.`);
      }

      const monthNumber = String(monthOptions.indexOf(ivaForm.mes) + 1).padStart(2, '0');
      const liquidationDate = `${ivaForm.anio}-${monthNumber}-28`;

      const liquidationLines: JournalLineDraft[] =
        ivaResult.ivaPagar > 0
          ? [
              makeLine(ivaVentasAccount, ivaResult.ivaVentas, 0),
              makeLine(ivaComprasAccount, 0, ivaResult.ivaCompras),
              makeLine(ivaPagarAccount, 0, ivaResult.ivaPagar),
            ]
          : [
              makeLine(ivaVentasAccount, ivaResult.ivaVentas, 0),
              makeLine(creditoIvaAccount, ivaResult.creditoAcumulado, 0),
              makeLine(ivaComprasAccount, 0, ivaResult.ivaCompras),
            ];

      await createDraft(
        `Liquidación IVA ${ivaForm.mes} ${ivaForm.anio}`,
        liquidationDate,
        `IVA-${ivaForm.anio}-${monthNumber}-LIQ`,
        liquidationLines
      );

      if (ivaResult.ivaPagar > 0) {
        if (!ivaPagarAccount || !bancosAccount) {
          const missing = [
            !ivaPagarAccount && 'IVA por Pagar al SRI',
            !bancosAccount && 'Bancos o Caja',
          ].filter(Boolean);
          throw new Error(`Faltan cuentas para el asiento de pago: ${missing.join(', ')}.`);
        }

        await createDraft(
          `Pago IVA SRI ${ivaForm.mes} ${ivaForm.anio}`,
          liquidationDate,
          `IVA-${ivaForm.anio}-${monthNumber}-PAGO`,
          [
            makeLine(ivaPagarAccount, ivaResult.ivaPagar, 0),
            makeLine(bancosAccount, 0, ivaResult.ivaPagar),
          ]
        );
      }

      toast({
        title: 'Borradores creados',
        description:
          ivaResult.ivaPagar > 0
            ? 'Se guardaron los borradores de liquidación y pago del IVA en Asientos.'
            : 'Se guardó el borrador de liquidación con crédito tributario acumulado.',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo guardar el módulo 104',
        description: error.message || 'Revisa el plan de cuentas y la configuración tributaria.',
      });
    } finally {
      setSaving104(false);
    }
  };

  const handleSaveAnticipoDrafts = async () => {
    if (!accounts || !companyId) return;
    setSavingAnticipo(true);

    try {
      const anticipoAccount = findAccount(accounts, {
        include: ['anticipo', 'renta'],
        types: ['ASSET'],
      });
      const bancosAccount =
        findAccount(accounts, { include: ['banco'], types: ['ASSET'] }) ??
        findAccount(accounts, { include: ['caja'], types: ['ASSET'] });
      const gastoIrAccount = findAccount(accounts, {
        include: ['impuesto', 'renta'],
        types: ['EXPENSE'],
      });
      const irPagarAccount = findAccount(accounts, {
        include: ['renta', 'pagar'],
        types: ['LIABILITY'],
      });
      const retencionIrCobrarAccount = findAccount(accounts, {
        include: ['retencion', 'ir', 'cobrar'],
        types: ['ASSET'],
      });
      const creditoIrAccount =
        findAccount(accounts, {
          include: ['credito', 'tributario', 'renta'],
          types: ['ASSET'],
        }) ?? retencionIrCobrarAccount;

      if (!anticipoAccount || !bancosAccount || !gastoIrAccount || !irPagarAccount) {
        const missing = [
          !anticipoAccount && 'Anticipo IR Pagado',
          !bancosAccount && 'Bancos o Caja',
          !gastoIrAccount && 'Gasto Impuesto a la Renta',
          !irPagarAccount && 'Impuesto a la Renta por Pagar',
        ].filter(Boolean);
        throw new Error(`Faltan cuentas para Anticipo IR: ${missing.join(', ')}.`);
      }

      const year = anticipoForm.anio;
      const cuota = anticipoResult.cuota;
      const impuestoCausado = anticipoResult.impuestoCausado;
      const saldoFinal = anticipoResult.saldoFinal;

      await createDraft(
        `Pago primera cuota anticipo IR ${year}`,
        `${year}-07-15`,
        `ANTICIPO-IR-${year}-CUOTA-1`,
        [makeLine(anticipoAccount, cuota, 0), makeLine(bancosAccount, 0, cuota)]
      );

      await createDraft(
        `Pago segunda cuota anticipo IR ${year}`,
        `${year}-09-15`,
        `ANTICIPO-IR-${year}-CUOTA-2`,
        [makeLine(anticipoAccount, cuota, 0), makeLine(bancosAccount, 0, cuota)]
      );

      await createDraft(
        `Provisión impuesto a la renta ${year}`,
        `${year}-12-31`,
        `ANTICIPO-IR-${year}-PROVISION`,
        [makeLine(gastoIrAccount, impuestoCausado, 0), makeLine(irPagarAccount, 0, impuestoCausado)]
      );

      const liquidationLines: JournalLineDraft[] = [
        makeLine(irPagarAccount, impuestoCausado, 0),
        makeLine(anticipoAccount, 0, anticipoResult.anticipoNeto),
      ];

      if (anticipoForm.retencionesAnteriores > 0 && retencionIrCobrarAccount) {
        liquidationLines.push(
          makeLine(retencionIrCobrarAccount, 0, anticipoForm.retencionesAnteriores)
        );
      }

      if (saldoFinal > 0) {
        liquidationLines.push(makeLine(bancosAccount, 0, saldoFinal));
      } else if (saldoFinal < 0 && creditoIrAccount) {
        liquidationLines.push(makeLine(creditoIrAccount, Math.abs(saldoFinal), 0));
      }

      await createDraft(
        `Liquidación final impuesto a la renta ${year + 1}`,
        `${year + 1}-04-15`,
        `ANTICIPO-IR-${year}-LIQUIDACION`,
        liquidationLines
      );

      toast({
        title: 'Ciclo contable generado',
        description:
          'Se guardaron los 4 borradores del anticipo IR en Asientos para su revisión y publicación.',
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo guardar el anticipo IR',
        description: error.message || 'Revisa el plan de cuentas y los datos del cálculo.',
      });
    } finally {
      setSavingAnticipo(false);
    }
  };

  const addAtsRow = () => {
    if (!atsDraft.ruc.trim() || !atsDraft.numero.trim()) {
      toast({
        variant: 'destructive',
        title: 'Datos incompletos',
        description: 'Ingresa RUC y número de comprobante antes de agregar la transacción.',
      });
      return;
    }

    setAtsRows((current) => [
      ...current,
      {
        id: `${Date.now()}`,
        ...atsDraft,
      },
    ]);
    setAtsDraft((current) => ({
      ...current,
      ruc: '',
      numero: '',
      base15: 0,
      base0: 0,
      iva: 0,
      retIrPct: 0,
      retIvaPct: 0,
    }));
  };

  const exportAts = (format: 'csv' | 'txt') => {
    if (atsRows.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Sin transacciones',
        description: 'Agrega compras o ventas antes de exportar el ATS.',
      });
      return;
    }

    if (format === 'csv') {
      downloadTextFile('ats-transaccional.csv', buildCsv(atsRows), 'text/csv;charset=utf-8');
    } else {
      downloadTextFile('ats-transaccional.txt', buildTxt(atsRows), 'text/plain;charset=utf-8');
    }
  };

  const operationalForms = [
    {
      key: 'f104',
      code: '104',
      title: 'IVA mensual',
      subtitle:
        'Ventas, compras, notas de crédito y crédito tributario del mes. Genera los borradores contables del ciclo.',
      frequency: 'Mensual',
      category: 'Módulos operativos' as const,
      content: (
        <Card>
          <CardContent className="grid gap-4 px-0 pt-0 lg:grid-cols-2">
            <div className="space-y-4">
              <div className="grid gap-4 md:grid-cols-3">
                <div className="space-y-2">
                  <Label>Mes</Label>
                  <Select
                    value={ivaForm.mes}
                    onValueChange={(value) => setIvaForm((current) => ({ ...current, mes: value }))}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {monthOptions.map((month) => (
                        <SelectItem key={month} value={month}>
                          {month}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Año</Label>
                  <Input
                    type="number"
                    value={ivaForm.anio}
                    onChange={(event) =>
                      setIvaForm((current) => ({
                        ...current,
                        anio: parseNumber(event.target.value),
                      }))
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>Tarifa IVA %</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={ivaForm.tarifaIva}
                    onChange={(event) =>
                      setIvaForm((current) => ({
                        ...current,
                        tarifaIva: parseNumber(event.target.value),
                      }))
                    }
                  />
                </div>
              </div>

              <Card className="border-blue-200 bg-blue-50/50">
                <CardContent className="flex flex-col gap-3 p-4 text-sm md:flex-row md:items-center md:justify-between">
                  <div>
                    <p className="font-medium text-blue-950">Datos automaticos del sistema</p>
                    <p className="text-blue-800">
                      {loading104Data
                        ? 'Calculando compras, facturas y notas de credito...'
                        : `${monthlyIvaSummary.facturasCount} facturas, ${monthlyIvaSummary.comprasCount} compras y ${monthlyIvaSummary.notasCreditoCount} notas de credito cargadas.`}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={loadMonthlyIvaData}
                    disabled={loading104Data || !companyId}
                  >
                    {loading104Data ? 'Calculando...' : 'Recalcular desde sistema'}
                  </Button>
                </CardContent>
              </Card>

              <div className="grid gap-4 md:grid-cols-2">
                <Card className="border-dashed">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Ventas del período</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <FieldNumber label="Ventas gravadas 15%" value={ivaForm.ventas15} disabled onChange={(value) => setIvaForm((c) => ({ ...c, ventas15: value }))} />
                    <FieldNumber label="Ventas tarifa 0%" value={ivaForm.ventas0} disabled onChange={(value) => setIvaForm((c) => ({ ...c, ventas0: value }))} />
                    <FieldNumber label="Exportaciones" value={ivaForm.exportaciones} onChange={(value) => setIvaForm((c) => ({ ...c, exportaciones: value }))} />
                    <FieldNumber label="Notas de crédito emitidas" value={ivaForm.notasCreditoEmitidas} onChange={(value) => setIvaForm((c) => ({ ...c, notasCreditoEmitidas: value }))} />
                  </CardContent>
                </Card>

                <Card className="border-dashed">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Compras del período</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <FieldNumber label="Compras gravadas" value={ivaForm.compras15} disabled onChange={(value) => setIvaForm((c) => ({ ...c, compras15: value }))} />
                    <FieldNumber label="Compras tarifa 0%" value={ivaForm.compras0} disabled onChange={(value) => setIvaForm((c) => ({ ...c, compras0: value }))} />
                    <FieldNumber label="Notas de crédito recibidas" value={ivaForm.notasCreditoRecibidas} onChange={(value) => setIvaForm((c) => ({ ...c, notasCreditoRecibidas: value }))} />
                    <FieldNumber label="Crédito mes anterior" value={ivaForm.creditoAnterior} onChange={(value) => setIvaForm((c) => ({ ...c, creditoAnterior: value }))} />
                    <FieldNumber label="Ret. IVA recibidas" value={ivaForm.retIvaRecibidas} onChange={(value) => setIvaForm((c) => ({ ...c, retIvaRecibidas: value }))} />
                  </CardContent>
                </Card>
              </div>
            </div>

            <div className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <MetricCard label="IVA en ventas" value={formatMoney(ivaResult.ivaVentas)} />
                <MetricCard label="IVA en compras" value={formatMoney(ivaResult.ivaCompras)} />
                <MetricCard label="IVA a pagar" value={formatMoney(ivaResult.ivaPagar)} tone={ivaResult.ivaPagar > 0 ? 'danger' : 'neutral'} />
                <MetricCard label="Credito acumulado" value={formatMoney(ivaResult.creditoAcumulado)} tone={ivaResult.creditoAcumulado > 0 ? 'success' : 'neutral'} />
                <MetricCard label="Factor 563" value={`${(form104Result.compras.cas563 * 100).toFixed(2)}%`} />
                <MetricCard label="Casillero 902" value={formatMoney(form104Result.resumen.cas902)} tone={form104Result.resumen.cas902 > 0 ? 'danger' : 'neutral'} />
              </div>

              <Card className="border-dashed">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Casilleros principales</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <RowValue label="401 Ventas 15% bruto" value={formatMoney(form104Result.ventas.cas401)} />
                  <RowValue label="411 Ventas 15% neto" value={formatMoney(form104Result.ventas.cas411)} />
                  <RowValue label="429 IVA ventas 15%" value={formatMoney(form104Result.ventas.cas429)} />
                  <RowValue label="499 IVA a liquidar" value={formatMoney(form104Result.ventas.cas499)} />
                  <RowValue label="500 Compras 15% bruto" value={formatMoney(form104Result.compras.cas500)} />
                  <RowValue label="507 Compras 0% bruto" value={formatMoney(form104Result.compras.cas507)} />
                  <RowValue label="517 Compras 0% neto" value={formatMoney(form104Result.compras.cas517)} />
                  <RowValue label="529 IVA compras" value={formatMoney(form104Result.compras.cas529)} />
                  <RowValue label="564 Credito tributario" value={formatMoney(form104Result.compras.cas564)} />
                  <RowValue label="601 Impuesto causado" value={formatMoney(form104Result.resumen.cas601)} />
                  <RowValue label="615 Credito proximo mes" value={formatMoney(form104Result.resumen.cas615)} />
                  <RowValue label="902 Total a pagar" value={formatMoney(form104Result.resumen.cas902)} />
                </CardContent>
              </Card>

              {(form104Result.validaciones.errores.length > 0 ||
                form104Result.validaciones.advertencias.length > 0) && (
                <Card className="border-amber-200 bg-amber-50/50">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Validacion SRI</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm text-amber-800">
                    {form104Result.validaciones.errores.map((item) => (
                      <p key={`error-${item.casillero}`}>
                        Error {item.casillero}: {item.mensaje}
                      </p>
                    ))}
                    {form104Result.validaciones.advertencias.map((item) => (
                      <p key={`warning-${item.casillero}`}>
                        Aviso {item.casillero}: {item.mensaje}
                      </p>
                    ))}
                  </CardContent>
                </Card>
              )}

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleSaveIvaDeclaration}
                  disabled={saving104Declaration || !companyId}
                >
                  <BookCheck className="mr-2 h-4 w-4" />
                  {saving104Declaration ? 'Guardando...' : 'Generar declaracion 104'}
                </Button>
                <Button onClick={handleSaveIvaDrafts} disabled={saving104 || !companyId}>
                  <BookCheck className="mr-2 h-4 w-4" />
                  {saving104 ? 'Guardando...' : 'Guardar borradores 104'}
                </Button>
                <Button variant="outline" asChild>
                  <Link href="/asientos">Revisar en Asientos</Link>
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      ),
    },
    {
      key: 'anticipo',
      code: 'IR-ANT',
      title: 'Anticipo IR',
      subtitle:
        'Aplica la fórmula oficial de los cuatro componentes y prepara los cuatro asientos del ciclo.',
      frequency: 'Anual',
      category: 'Módulos operativos' as const,
      content: (
        <Card>
          <CardContent className="space-y-4 px-0 pt-0">
            <div className="grid gap-4 md:grid-cols-4">
              <FieldNumber label="Año fiscal" value={anticipoForm.anio} onChange={(value) => setAnticipoForm((c) => ({ ...c, anio: value }))} />
              <FieldNumber label="Activos" value={anticipoForm.activos} onChange={(value) => setAnticipoForm((c) => ({ ...c, activos: value }))} />
              <FieldNumber label="Patrimonio" value={anticipoForm.patrimonio} onChange={(value) => setAnticipoForm((c) => ({ ...c, patrimonio: value }))} />
              <FieldNumber label="Ingresos" value={anticipoForm.ingresos} onChange={(value) => setAnticipoForm((c) => ({ ...c, ingresos: value }))} />
              <FieldNumber label="Costos y gastos" value={anticipoForm.costos} onChange={(value) => setAnticipoForm((c) => ({ ...c, costos: value }))} />
              <FieldNumber label="Retenciones año anterior" value={anticipoForm.retencionesAnteriores} onChange={(value) => setAnticipoForm((c) => ({ ...c, retencionesAnteriores: value }))} />
              <FieldNumber label="Exoneraciones" value={anticipoForm.exoneraciones} onChange={(value) => setAnticipoForm((c) => ({ ...c, exoneraciones: value }))} />
              <FieldNumber label="Utilidad antes IR" value={anticipoForm.utilidadAntesIr} onChange={(value) => setAnticipoForm((c) => ({ ...c, utilidadAntesIr: value }))} />
              <FieldNumber label="Tasa IR %" value={anticipoForm.tasaIr} onChange={(value) => setAnticipoForm((c) => ({ ...c, tasaIr: value }))} />
            </div>

            <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-5">
              <MetricCard label="Anticipo bruto" value={formatMoney(anticipoResult.anticipoBruto)} />
              <MetricCard label="Anticipo neto" value={formatMoney(anticipoResult.anticipoNeto)} />
              <MetricCard label="Cuota julio" value={formatMoney(anticipoResult.cuota)} />
              <MetricCard label="Cuota septiembre" value={formatMoney(anticipoResult.cuota)} />
              <MetricCard label="IR causado" value={formatMoney(anticipoResult.impuestoCausado)} />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="border-dashed">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Desglose de la fórmula</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <RowValue label="0.2% Activos" value={formatMoney(anticipoResult.componenteActivos)} />
                  <RowValue label="0.2% Patrimonio" value={formatMoney(anticipoResult.componentePatrimonio)} />
                  <RowValue label="0.4% Ingresos" value={formatMoney(anticipoResult.componenteIngresos)} />
                  <RowValue label="0.4% Costos" value={formatMoney(anticipoResult.componenteCostos)} />
                  <RowValue label="(-) Retenciones anteriores" value={formatMoney(anticipoForm.retencionesAnteriores)} />
                  <RowValue label="(-) Exoneraciones" value={formatMoney(anticipoForm.exoneraciones)} />
                </CardContent>
              </Card>

              <Card className="border-dashed">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Liquidación final en abril</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <RowValue label="Impuesto causado" value={formatMoney(anticipoResult.impuestoCausado)} />
                  <RowValue label="Anticipo acumulado" value={formatMoney(anticipoResult.anticipoNeto)} />
                  <RowValue label="Retenciones aplicadas" value={formatMoney(anticipoForm.retencionesAnteriores)} />
                  <RowValue label={anticipoResult.saldoFinal >= 0 ? 'Saldo a pagar' : 'Saldo a favor'} value={formatMoney(Math.abs(anticipoResult.saldoFinal))} />
                </CardContent>
              </Card>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button onClick={handleSaveAnticipoDrafts} disabled={savingAnticipo || !companyId}>
                <Landmark className="mr-2 h-4 w-4" />
                {savingAnticipo ? 'Guardando...' : 'Guardar ciclo contable'}
              </Button>
              <Button variant="outline" asChild>
                <Link href="/asientos">Revisar borradores</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      ),
    },
    {
      key: 'ats',
      code: 'ATS',
      title: 'ATS Transaccional',
      subtitle:
        'Registra compras y ventas con retenciones, calcula el resumen del período y exporta TXT o CSV.',
      frequency: 'Mensual',
      category: 'Módulos operativos' as const,
      content: (
        <Card>
          <CardContent className="space-y-4 px-0 pt-0">
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
              <div className="space-y-2">
                <Label>Tipo</Label>
                <Select
                  value={atsDraft.tipo}
                  onValueChange={(value: 'compra' | 'venta') =>
                    setAtsDraft((current) => ({ ...current, tipo: value }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="compra">Compra</SelectItem>
                    <SelectItem value="venta">Venta</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <FieldText label="RUC / CI" value={atsDraft.ruc} onChange={(value) => setAtsDraft((c) => ({ ...c, ruc: value }))} />
              <FieldText label="N.º comprobante" value={atsDraft.numero} onChange={(value) => setAtsDraft((c) => ({ ...c, numero: value }))} />
              <FieldNumber label="Base 15%" value={atsDraft.base15} onChange={(value) => setAtsDraft((c) => ({ ...c, base15: value }))} />
              <FieldNumber label="Base 0%" value={atsDraft.base0} onChange={(value) => setAtsDraft((c) => ({ ...c, base0: value }))} />
              <FieldNumber label="IVA" value={atsDraft.iva} onChange={(value) => setAtsDraft((c) => ({ ...c, iva: value }))} />
              <FieldNumber label="Ret. IR %" value={atsDraft.retIrPct} onChange={(value) => setAtsDraft((c) => ({ ...c, retIrPct: value }))} />
              <FieldNumber label="Ret. IVA %" value={atsDraft.retIvaPct} onChange={(value) => setAtsDraft((c) => ({ ...c, retIvaPct: value }))} />
              <FieldText label="Comprobante" value={atsDraft.comprobante} onChange={(value) => setAtsDraft((c) => ({ ...c, comprobante: value }))} />
              <FieldText label="Sustento tributario" value={atsDraft.sustento} onChange={(value) => setAtsDraft((c) => ({ ...c, sustento: value }))} />
            </div>

            <div className="flex flex-wrap gap-2">
              <Button onClick={addAtsRow}>
                <Plus className="mr-2 h-4 w-4" />
                Agregar transacción
              </Button>
              <Button variant="outline" onClick={() => exportAts('csv')}>
                <Download className="mr-2 h-4 w-4" />
                Exportar CSV
              </Button>
              <Button variant="outline" onClick={() => exportAts('txt')}>
                <Download className="mr-2 h-4 w-4" />
                Exportar TXT
              </Button>
            </div>

            <div className="grid gap-4 md:grid-cols-5">
              <MetricCard label="Compras" value={formatMoney(atsSummary.compras)} />
              <MetricCard label="Ventas" value={formatMoney(atsSummary.ventas)} />
              <MetricCard label="IVA" value={formatMoney(atsSummary.iva)} />
              <MetricCard label="Ret. IR" value={formatMoney(atsSummary.retIr)} />
              <MetricCard label="Ret. IVA" value={formatMoney(atsSummary.retIva)} />
            </div>

            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Tipo</th>
                    <th className="px-3 py-2 font-semibold">RUC</th>
                    <th className="px-3 py-2 font-semibold">Comprobante</th>
                    <th className="px-3 py-2 font-semibold">Base 15%</th>
                    <th className="px-3 py-2 font-semibold">IVA</th>
                    <th className="px-3 py-2 font-semibold">Ret. IR %</th>
                    <th className="px-3 py-2 font-semibold">Ret. IVA %</th>
                    <th className="px-3 py-2 font-semibold">Sustento</th>
                  </tr>
                </thead>
                <tbody>
                  {atsRows.length > 0 ? (
                    atsRows.map((row) => (
                      <tr key={row.id} className="border-t">
                        <td className="px-3 py-2 capitalize">{row.tipo}</td>
                        <td className="px-3 py-2 font-mono">{row.ruc}</td>
                        <td className="px-3 py-2">{row.numero}</td>
                        <td className="px-3 py-2">{formatMoney(row.base15)}</td>
                        <td className="px-3 py-2">{formatMoney(row.iva)}</td>
                        <td className="px-3 py-2">{row.retIrPct.toFixed(2)}%</td>
                        <td className="px-3 py-2">{row.retIvaPct.toFixed(2)}%</td>
                        <td className="px-3 py-2">{row.sustento}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={8} className="px-3 py-10 text-center text-muted-foreground">
                        Aún no has registrado transacciones ATS en este módulo.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      ),
    },
  ];

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Módulos Tributarios SRI
            </h1>
            <p className="text-sm text-muted-foreground">
              Herramientas interactivas para IVA, anticipo de renta y ATS integradas con ContabFlow.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" asChild>
            <Link href="/configuracion-fiscal">Configuración fiscal</Link>
          </Button>
          <Button asChild className="rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90">
            <Link href="/asientos">Ver Asientos</Link>
          </Button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-7xl space-y-6">
          <Card className={missingTaxAccounts.length > 0 ? 'border-amber-200' : 'border-green-200'}>
            <CardHeader>
              <CardTitle className="text-base">Validación del plan de cuentas tributario</CardTitle>
              <CardDescription>
                Verifica si el plan actual ya tiene las cuentas mínimas para IVA, retenciones, renta, ISD e ICE.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {missingTaxAccounts.length > 0 ? (
                <>
                  <div className="flex flex-wrap items-center gap-2 text-sm text-amber-700">
                    <Badge variant="outline" className="border-amber-300 text-amber-700">
                      {missingTaxAccounts.length} cuentas faltantes
                    </Badge>
                    <span>
                      Si no las creas, los módulos tributarios seguirán calculando pero no podrán generar todos
                      los borradores contables.
                    </span>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {missingTaxAccounts.map((account) => (
                      <div key={account.key} className="rounded-md border border-amber-200 bg-amber-50/60 p-3">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="font-medium text-foreground">
                              {account.code} - {account.name}
                            </p>
                            <p className="mt-1 text-sm text-muted-foreground">{account.description}</p>
                          </div>
                          <Badge variant="outline">{account.type}</Badge>
                        </div>
                        <p className="mt-2 text-xs text-muted-foreground">
                          Naturaleza {account.naturaleza}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Grupo sugerido: {hierarchySuggestionMap[account.group].label}
                        </p>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={createSuggestedTaxAccounts} disabled={creatingAccounts}>
                      <Plus className="mr-2 h-4 w-4" />
                      {creatingAccounts ? 'Creando cuentas...' : 'Crear cuentas sugeridas'}
                    </Button>
                    <Button variant="outline" asChild>
                      <Link href="/plan-de-cuentas">Abrir Plan de Cuentas</Link>
                    </Button>
                  </div>
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-2 text-sm text-green-700">
                  <Badge variant="outline" className="border-green-300 text-green-700">
                    Plan tributario completo
                  </Badge>
                  <span>El plan de cuentas ya tiene la base mínima para operar los módulos tributarios.</span>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Dónde quedó integrado</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-muted-foreground">
                <p>• Formulario 104: módulo fiscal con salida a borradores contables.</p>
                <p>• Anticipo IR: módulo fiscal con ciclo completo de 4 asientos.</p>
                <p>• ATS: registro transaccional y exportación lista para SRI.</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Parámetros activos</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">IVA</span>
                  <Badge variant="outline">{ivaRate}%</Badge>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">IR sociedades</span>
                  <Badge variant="outline">{tasaIrBase}%</Badge>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Salida contable</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-muted-foreground">
                <p>Los módulos 104 y Anticipo IR guardan borradores reales en `Asientos`.</p>
                <p>ATS exporta TXT o CSV y deja resumen operativo del período.</p>
              </CardContent>
            </Card>
          </div>

          <SriFormCenter companyId={companyId} operationalForms={operationalForms} />
        </div>
      </main>
    </div>
  );
}

function FieldNumber({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <Input
        type="number"
        step="0.01"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(parseNumber(event.target.value))}
      />
    </div>
  );
}

function FieldText({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <Input value={value} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

function MetricCard({
  label,
  value,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  tone?: 'neutral' | 'danger' | 'success';
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <span
          className={`text-2xl font-bold ${
            tone === 'danger'
              ? 'text-red-600'
              : tone === 'success'
                ? 'text-green-600'
                : 'text-foreground'
          }`}
        >
          {value}
        </span>
      </CardContent>
    </Card>
  );
}

function RowValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium text-foreground">{value}</span>
    </div>
  );
}

function ivaSafe(value: number) {
  return Number.isFinite(value) ? value : 0;
}

