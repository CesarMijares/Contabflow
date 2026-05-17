'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { useToast } from '@/hooks/use-toast';
import { calcularFormulario104, type Form104Purchase, type Form104Sale } from '@/lib/form104';
import type { Form102Result } from '@/lib/form102';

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
  notasDebitoEmitidas: number;
  notasDebitoRecibidas: number;
  facturasCount: number;
  comprasCount: number;
  notasCreditoCount: number;
  notasDebitoCount: number;
};

type Monthly104Source = {
  ventas: Form104Sale[];
  compras: Form104Purchase[];
};

type Monthly104SourceDetail = {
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

type Form102State = {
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
};

type Form102SourceDetail = {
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

type StoredForm102Declaration = {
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

const form102CanastaByYear: Record<number, number> = {
  2025: 798.31,
  2026: 821.8,
};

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

const defaultForm102State = (): Form102State => ({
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

function filenameFromDisposition(disposition: string | null, fallback: string) {
  if (!disposition) return fallback;
  const utfMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utfMatch?.[1]) return decodeURIComponent(utfMatch[1].replace(/"/g, ''));
  const quotedMatch = disposition.match(/filename="([^"]+)"/i);
  if (quotedMatch?.[1]) return quotedMatch[1];
  const plainMatch = disposition.match(/filename=([^;]+)/i);
  return plainMatch?.[1]?.trim() || fallback;
}

export default function TributosSriPage() {
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const companyId = userProfile?.activeCompanyId;
  const [accounts, setAccounts] = useState<FirestoreAccount[]>([]);
  const [impuestosConfig, setImpuestosConfig] = useState<TaxConfig | null>(null);

  const loadTaxWorkbench = useCallback(async () => {
    if (!companyId || !user) {
      setAccounts([]);
      setImpuestosConfig(null);
      return;
    }

    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/tributos-sri/workbench?companyId=${encodeURIComponent(companyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo cargar el módulo tributario.');
      }
      setAccounts((result?.accounts ?? []) as FirestoreAccount[]);
      setImpuestosConfig((result?.impuestosConfig ?? null) as TaxConfig | null);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo cargar el módulo tributario',
        description: error.message || 'Revisa tus permisos y vuelve a intentarlo.',
      });
    }
  }, [companyId, toast, user]);

  useEffect(() => {
    void loadTaxWorkbench();
  }, [loadTaxWorkbench]);

  const ivaRate = impuestosConfig?.iva ?? 15;
  const tasaIrBase = impuestosConfig?.impuesto_renta_sociedades ?? 25;

  const [ivaForm, setIvaForm] = useState<IVAFormState>(() => defaultIvaState(15));
  const [anticipoForm, setAnticipoForm] = useState<AnticipoIRState>(() =>
    defaultAnticipoState(25)
  );
  const [form102, setForm102] = useState<Form102State>(() => defaultForm102State());
  const [form102Result, setForm102Result] = useState<Form102Result | null>(null);
  const [form102SourceDetails, setForm102SourceDetails] = useState<Form102SourceDetail[]>([]);
  const [storedForm102, setStoredForm102] = useState<StoredForm102Declaration | null>(null);
  const [loading102, setLoading102] = useState(false);
  const [loadingSaved102, setLoadingSaved102] = useState(false);
  const [saving102, setSaving102] = useState(false);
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
    notasDebitoEmitidas: 0,
    notasDebitoRecibidas: 0,
    facturasCount: 0,
    comprasCount: 0,
    notasCreditoCount: 0,
    notasDebitoCount: 0,
  });
  const [monthly104Source, setMonthly104Source] = useState<Monthly104Source>({
    ventas: [],
    compras: [],
  });
  const [monthly104SourceDetails, setMonthly104SourceDetails] = useState<Monthly104SourceDetail[]>([]);
  const [savingAnticipo, setSavingAnticipo] = useState(false);
  const [creatingAccounts, setCreatingAccounts] = useState(false);
  const [loadingAtsData, setLoadingAtsData] = useState(false);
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

  const hasSavedForm102 =
    storedForm102?.formCode === '102' && Number(storedForm102.periodYear) === Number(form102.anio);
  const canExportForm102 = Boolean(hasSavedForm102 && !loading102 && !saving102 && !loadingSaved102 && companyId);

  const loadSavedForm102Status = useCallback(async () => {
    if (!companyId || !user || !form102.anio) {
      setStoredForm102(null);
      return;
    }

    setLoadingSaved102(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/tributos-sri/form102/status?companyId=${encodeURIComponent(companyId)}&year=${encodeURIComponent(form102.anio)}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'No se pudo consultar la declaracion 102 guardada.');
      }

      setStoredForm102(payload.exists ? (payload.declaration as StoredForm102Declaration) : null);
    } catch (error) {
      console.error('Error consultando declaracion 102 guardada:', error);
      setStoredForm102(null);
    } finally {
      setLoadingSaved102(false);
    }
  }, [companyId, form102.anio, user]);

  useEffect(() => {
    void loadSavedForm102Status();
  }, [loadSavedForm102Status]);

  const loadMonthlyIvaData = useCallback(async () => {
    if (!companyId || !user) return;

    const monthNumber = monthOptions.indexOf(ivaForm.mes) + 1;
    if (monthNumber <= 0 || !ivaForm.anio) return;

    setLoading104Data(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/tributos-sri/form104/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId,
          year: ivaForm.anio,
          month: monthNumber,
          tarifaIva: ivaForm.tarifaIva,
          creditoAnterior: ivaForm.creditoAnterior,
          retIvaRecibidas: ivaForm.retIvaRecibidas,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo calcular el IVA mensual.');
      }

      const summary = result.summary as MonthlyIvaSummary;
      const source = result.source as Monthly104Source;

      setMonthlyIvaSummary(summary);
      setMonthly104Source(source);
      setMonthly104SourceDetails(result.sourceDetails ?? []);
      setIvaForm((current) => ({
        ...current,
        ventas15: ivaSafe(summary.ventas15),
        ventas0: ivaSafe(summary.ventas0),
        compras15: ivaSafe(summary.compras15),
        compras0: ivaSafe(summary.compras0),
        notasCreditoEmitidas: ivaSafe(summary.notasCreditoEmitidas),
        notasCreditoRecibidas: ivaSafe(summary.notasCreditoRecibidas),
      }));
    } catch (error: any) {
      console.error('Error cargando datos automaticos del 104:', error);
      toast({
        variant: 'destructive',
        title: 'No se pudo calcular el IVA mensual',
        description: error.message || 'Revisa permisos del modulo tributario para la empresa activa.',
      });
    } finally {
      setLoading104Data(false);
    }
  }, [companyId, ivaForm.anio, ivaForm.creditoAnterior, ivaForm.mes, ivaForm.retIvaRecibidas, ivaForm.tarifaIva, toast, user]);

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
      await loadTaxWorkbench();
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

  const handleSaveIvaDeclaration = async () => {
    if (!companyId || !user) return;

    const monthNumber = String(monthOptions.indexOf(ivaForm.mes) + 1).padStart(2, '0');

    setSaving104Declaration(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/tributos-sri/form104/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId,
          year: ivaForm.anio,
          month: Number(monthNumber),
          tarifaIva: ivaForm.tarifaIva,
          creditoAnterior: ivaForm.creditoAnterior,
          retIvaRecibidas: ivaForm.retIvaRecibidas,
          save: true,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo guardar la declaracion 104.');
      }

      setMonthlyIvaSummary(result.summary as MonthlyIvaSummary);
      setMonthly104Source(result.source as Monthly104Source);
      setMonthly104SourceDetails(result.sourceDetails ?? []);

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
    if (!companyId || !user) return;

    const monthNumber = String(monthOptions.indexOf(ivaForm.mes) + 1).padStart(2, '0');

    setSaving104(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/tributos-sri/form104/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId,
          year: ivaForm.anio,
          month: Number(monthNumber),
          tarifaIva: ivaForm.tarifaIva,
          creditoAnterior: ivaForm.creditoAnterior,
          retIvaRecibidas: ivaForm.retIvaRecibidas,
          createDrafts: true,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo guardar el modulo 104.');
      }

      setMonthlyIvaSummary(result.summary as MonthlyIvaSummary);
      setMonthly104Source(result.source as Monthly104Source);
      setMonthly104SourceDetails(result.sourceDetails ?? []);

      toast({
        title: 'Borradores creados',
        description: `Se guardaron ${result.draftEntries?.length ?? 1} borradores del modulo 104 en Asientos.`,
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo guardar el modulo 104',
        description: error.message || 'Revisa el plan de cuentas y la configuracion tributaria.',
      });
    } finally {
      setSaving104(false);
    }
  };

  const handleGenerateForm102 = async (save = false) => {
    if (!companyId || !user) return;
    if (save) {
      setSaving102(true);
    } else {
      setLoading102(true);
    }

    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/tributos-sri/form102/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId,
          year: form102.anio,
          save,
          overrides: {
            gastosPersonales: form102.gastosPersonales,
            gastosPersonalesVivienda: form102.gastosPersonalesVivienda,
            gastosPersonalesSalud: form102.gastosPersonalesSalud,
            gastosPersonalesEducacion: form102.gastosPersonalesEducacion,
            gastosPersonalesAlimentacion: form102.gastosPersonalesAlimentacion,
            gastosPersonalesVestimenta: form102.gastosPersonalesVestimenta,
            gastosPersonalesTurismo: form102.gastosPersonalesTurismo,
            cargasFamiliares: form102.cargasFamiliares,
            aplicaDiscapacidadEnfermedad: form102.aplicaDiscapacidadEnfermedad,
            aplicaTituloPersonalDiscapacidadEnfermedad:
              form102.aplicaTituloPersonalDiscapacidadEnfermedad,
            aplicaGalapagos: form102.aplicaGalapagos,
            canastaBasicaFamiliar: form102.canastaBasicaFamiliar,
            rebajaGastosPersonalesManual:
              form102.rebajaGastosPersonalesManual > 0
                ? form102.rebajaGastosPersonalesManual
                : undefined,
            ingresosRelacionDependencia: form102.ingresosRelacionDependencia,
            ingresosNoRegistrados: form102.ingresosNoRegistrados,
            ingresosExentos: form102.ingresosExentos,
            deduccionesAdicionales: form102.deduccionesAdicionales,
            anticipoPagado: form102.anticipoPagado,
            retencionesFuente: form102.retencionesFuente,
            retencionesRelacionDependencia: form102.retencionesRelacionDependencia,
            creditoTributarioAniosAnteriores: form102.creditoTributarioAniosAnteriores,
            creditoISD: form102.creditoISD,
            rimpe: form102.rimpe,
            impuestoUnico: form102.impuestoUnico,
          },
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'No se pudo generar el formulario 102.');
      }

      setForm102Result(payload.result as Form102Result);
      setForm102SourceDetails(payload.sourceDetails ?? []);
      if (save) {
        setStoredForm102({
          formCode: '102',
          formName: 'IR Persona Natural Obligada',
          periodYear: form102.anio,
          periodLabel: String(form102.anio),
          status: 'generated',
          source: 'system',
          esValida: payload.result?.validaciones?.errores?.length === 0,
        });
        void loadSavedForm102Status();
      }
      toast({
        title: save ? 'Formulario 102 guardado' : 'Formulario 102 calculado',
        description: save
          ? `Se guardó la declaración anual ${form102.anio} con datos contables.`
          : `Se calculó el Impuesto a la Renta personas naturales ${form102.anio}.`,
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo generar el formulario 102',
        description: error.message || 'Revisa permisos, plan y asientos publicados.',
      });
    } finally {
      setLoading102(false);
      setSaving102(false);
    }
  };

  const handleExportForm102 = async () => {
    if (!companyId || !user) return;
    if (!hasSavedForm102) {
      toast({
        title: 'Declaración 102 pendiente',
        description: 'Guarda la declaración 102 antes de exportar el Excel oficial.',
      });
      return;
    }

    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/tributos-sri/form102/export?companyId=${encodeURIComponent(companyId)}&year=${encodeURIComponent(form102.anio)}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || 'No se pudo exportar el formulario 102.');
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filenameFromDisposition(
        response.headers.get('Content-Disposition'),
        `contabflow-formulario-102-${form102.anio}.xlsx`
      );
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo exportar el 102',
        description: error.message || 'Guarda primero la declaración 102 y vuelve a intentar.',
      });
    }
  };

  const handleSaveAnticipoDrafts = async () => {
    if (!companyId || !user) return;
    setSavingAnticipo(true);

    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/tributos-sri/anticipo-ir/drafts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId,
          year: anticipoForm.anio,
          activos: anticipoForm.activos,
          patrimonio: anticipoForm.patrimonio,
          ingresos: anticipoForm.ingresos,
          costos: anticipoForm.costos,
          retencionesAnteriores: anticipoForm.retencionesAnteriores,
          exoneraciones: anticipoForm.exoneraciones,
          utilidadAntesIr: anticipoForm.utilidadAntesIr,
          tasaIr: anticipoForm.tasaIr,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo generar el anticipo IR.');
      }

      toast({
        title: 'Ciclo contable generado',
        description: `Se guardaron ${result.entries?.length ?? 4} borradores del anticipo IR en Asientos.`,
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo guardar el anticipo IR',
        description: error.message || 'Revisa el plan de cuentas y los datos del calculo.',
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

  const loadAtsData = useCallback(async () => {
    if (!companyId || !user) return;

    const monthNumber = monthOptions.indexOf(ivaForm.mes) + 1;
    if (monthNumber <= 0 || !ivaForm.anio) return;

    setLoadingAtsData(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/tributos-sri/ats/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId,
          year: ivaForm.anio,
          month: monthNumber,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo cargar el ATS desde el sistema.');
      }

      setAtsRows(result.rows ?? []);
      toast({
        title: 'ATS cargado desde el sistema',
        description: `Se cargaron ${result.rows?.length ?? 0} transacciones de ${ivaForm.mes} ${ivaForm.anio}.`,
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo cargar el ATS',
        description: error.message || 'Revisa permisos de compras y facturas para la empresa activa.',
      });
    } finally {
      setLoadingAtsData(false);
    }
  }, [companyId, ivaForm.anio, ivaForm.mes, toast, user]);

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
        <Card className="overflow-hidden border-blue-100">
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
                <Card className="border-blue-100">
                  <CardHeader className="border-b border-blue-100 bg-blue-50/70 pb-3">
                    <CardTitle className="text-base">Ventas del período</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <FieldNumber label="Ventas gravadas 15%" value={ivaForm.ventas15} disabled onChange={(value) => setIvaForm((c) => ({ ...c, ventas15: value }))} />
                    <FieldNumber label="Ventas tarifa 0%" value={ivaForm.ventas0} disabled onChange={(value) => setIvaForm((c) => ({ ...c, ventas0: value }))} />
                    <FieldNumber label="Exportaciones" value={ivaForm.exportaciones} onChange={(value) => setIvaForm((c) => ({ ...c, exportaciones: value }))} />
                    <FieldNumber label="Notas de crédito emitidas" value={ivaForm.notasCreditoEmitidas} onChange={(value) => setIvaForm((c) => ({ ...c, notasCreditoEmitidas: value }))} />
                  </CardContent>
                </Card>

                <Card className="border-blue-100">
                  <CardHeader className="border-b border-blue-100 bg-blue-50/70 pb-3">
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

              <Card className="overflow-hidden border-blue-100">
                <CardHeader className="border-b border-blue-100 bg-blue-50/70">
                  <CardTitle className="text-base">Trazabilidad documental 104</CardTitle>
                  <CardDescription>
                    Compras, facturas y notas de credito que alimentan el IVA mensual.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="overflow-x-auto rounded-md border">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/50 text-left">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Tipo</th>
                          <th className="px-3 py-2 font-semibold">Documento</th>
                          <th className="px-3 py-2 font-semibold">Tercero</th>
                          <th className="px-3 py-2 font-semibold">Fecha</th>
                          <th className="px-3 py-2 font-semibold">Base 15%</th>
                          <th className="px-3 py-2 font-semibold">Base 0%</th>
                          <th className="px-3 py-2 font-semibold">IVA</th>
                          <th className="px-3 py-2 font-semibold">Estado</th>
                          <th className="px-3 py-2 font-semibold">Ficha</th>
                        </tr>
                      </thead>
                      <tbody>
                        {monthly104SourceDetails.length > 0 ? (
                          monthly104SourceDetails.map((item) => (
                            <tr key={`${item.type}-${item.id}`} className="border-t">
                              <td className="px-3 py-2 capitalize">{item.type}</td>
                              <td className="px-3 py-2 font-medium">{item.document}</td>
                              <td className="px-3 py-2">{item.thirdParty}</td>
                              <td className="px-3 py-2">{item.date || '-'}</td>
                              <td className="px-3 py-2">{formatMoney(item.base15)}</td>
                              <td className="px-3 py-2">{formatMoney(item.base0)}</td>
                              <td className="px-3 py-2">{formatMoney(item.iva)}</td>
                              <td className="px-3 py-2">{item.status || '-'}</td>
                              <td className="px-3 py-2">
                                <Button asChild variant="outline" size="sm" className="rounded-[3px]">
                                  <Link href={item.href}>Abrir</Link>
                                </Button>
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan={9} className="px-3 py-10 text-center text-muted-foreground">
                              Genera el IVA mensual para ver la trazabilidad por documento.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>

              <Card className="border-blue-100">
                <CardHeader className="border-b border-blue-100 bg-blue-50/70 pb-3">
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
      key: 'f102-operativo',
      code: '102',
      title: 'IR Persona Natural Obligada',
      subtitle:
        'Genera el Formulario 102 desde asientos publicados, balance, resultados y ajustes tributarios manuales.',
      frequency: 'Anual',
      category: 'Módulos operativos' as const,
      content: (
        <Card className="overflow-hidden border-blue-100">
          <CardContent className="space-y-4 px-0 pt-0">
            <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-4">
              <FieldNumber label="Año fiscal" value={form102.anio} onChange={(value) => setForm102((c) => ({ ...c, anio: value }))} />
              <FieldNumber label="Gastos personales" value={form102.gastosPersonales} onChange={(value) => setForm102((c) => ({ ...c, gastosPersonales: value }))} />
              <FieldNumber label="Rebaja manual GP" value={form102.rebajaGastosPersonalesManual} onChange={(value) => setForm102((c) => ({ ...c, rebajaGastosPersonalesManual: value }))} />
              <FieldNumber label="Ingresos relación dependencia" value={form102.ingresosRelacionDependencia} onChange={(value) => setForm102((c) => ({ ...c, ingresosRelacionDependencia: value }))} />
              <FieldNumber label="Otros ingresos no registrados" value={form102.ingresosNoRegistrados} onChange={(value) => setForm102((c) => ({ ...c, ingresosNoRegistrados: value }))} />
              <FieldNumber label="Ingresos exentos" value={form102.ingresosExentos} onChange={(value) => setForm102((c) => ({ ...c, ingresosExentos: value }))} />
              <FieldNumber label="Deducciones adicionales" value={form102.deduccionesAdicionales} onChange={(value) => setForm102((c) => ({ ...c, deduccionesAdicionales: value }))} />
              <FieldNumber label="Anticipo pagado" value={form102.anticipoPagado} onChange={(value) => setForm102((c) => ({ ...c, anticipoPagado: value }))} />
              <FieldNumber label="Retenciones en la fuente" value={form102.retencionesFuente} onChange={(value) => setForm102((c) => ({ ...c, retencionesFuente: value }))} />
              <FieldNumber label="Retenciones relación dependencia" value={form102.retencionesRelacionDependencia} onChange={(value) => setForm102((c) => ({ ...c, retencionesRelacionDependencia: value }))} />
              <FieldNumber label="Crédito años anteriores" value={form102.creditoTributarioAniosAnteriores} onChange={(value) => setForm102((c) => ({ ...c, creditoTributarioAniosAnteriores: value }))} />
              <FieldNumber label="Crédito ISD" value={form102.creditoISD} onChange={(value) => setForm102((c) => ({ ...c, creditoISD: value }))} />
              <FieldNumber label="RIMPE" value={form102.rimpe} onChange={(value) => setForm102((c) => ({ ...c, rimpe: value }))} />
              <FieldNumber label="Impuesto único" value={form102.impuestoUnico} onChange={(value) => setForm102((c) => ({ ...c, impuestoUnico: value }))} />
            </div>

            <Card className="border-blue-100">
              <CardHeader className="border-b border-blue-100 bg-blue-50/70 pb-3">
                <CardTitle className="text-base">Rebaja de gastos personales 828</CardTitle>
                <CardDescription>
                  Calcula 18% del menor valor entre gastos personales y el límite por cargas familiares.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-3 xl:grid-cols-4">
                <FieldNumber label="Canasta básica familiar" value={form102.canastaBasicaFamiliar} onChange={(value) => setForm102((c) => ({ ...c, canastaBasicaFamiliar: value }))} />
                <FieldNumber label="Cargas familiares" value={form102.cargasFamiliares} onChange={(value) => setForm102((c) => ({ ...c, cargasFamiliares: value }))} />
                <FieldNumber label="Vivienda" value={form102.gastosPersonalesVivienda} onChange={(value) => setForm102((c) => ({ ...c, gastosPersonalesVivienda: value }))} />
                <FieldNumber label="Salud" value={form102.gastosPersonalesSalud} onChange={(value) => setForm102((c) => ({ ...c, gastosPersonalesSalud: value }))} />
                <FieldNumber label="Educación, arte y cultura" value={form102.gastosPersonalesEducacion} onChange={(value) => setForm102((c) => ({ ...c, gastosPersonalesEducacion: value }))} />
                <FieldNumber label="Alimentación" value={form102.gastosPersonalesAlimentacion} onChange={(value) => setForm102((c) => ({ ...c, gastosPersonalesAlimentacion: value }))} />
                <FieldNumber label="Vestimenta" value={form102.gastosPersonalesVestimenta} onChange={(value) => setForm102((c) => ({ ...c, gastosPersonalesVestimenta: value }))} />
                <FieldNumber label="Turismo" value={form102.gastosPersonalesTurismo} onChange={(value) => setForm102((c) => ({ ...c, gastosPersonalesTurismo: value }))} />
                <FieldBoolean label="Carga con discapacidad/enfermedad" checked={form102.aplicaDiscapacidadEnfermedad} onChange={(value) => setForm102((c) => ({ ...c, aplicaDiscapacidadEnfermedad: value }))} />
                <FieldBoolean label="Aplica a título personal" checked={form102.aplicaTituloPersonalDiscapacidadEnfermedad} onChange={(value) => setForm102((c) => ({ ...c, aplicaTituloPersonalDiscapacidadEnfermedad: value }))} />
                <FieldBoolean label="Régimen Galápagos" checked={form102.aplicaGalapagos} onChange={(value) => setForm102((c) => ({ ...c, aplicaGalapagos: value }))} />
              </CardContent>
            </Card>

            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={() => handleGenerateForm102(false)} disabled={loading102 || saving102 || !companyId}>
                <BookCheck className="mr-2 h-4 w-4" />
                {loading102 ? 'Calculando...' : 'Generar desde contabilidad'}
              </Button>
              <Button type="button" variant="outline" onClick={() => handleGenerateForm102(true)} disabled={loading102 || saving102 || !companyId}>
                <BookCheck className="mr-2 h-4 w-4" />
                {saving102 ? 'Guardando...' : 'Guardar declaración 102'}
              </Button>
              <Button
                type="button"
                variant={canExportForm102 ? 'default' : 'outline'}
                onClick={handleExportForm102}
                disabled={!canExportForm102}
                className={
                  canExportForm102
                    ? 'bg-[#107c41] text-white hover:bg-[#0b6a35]'
                    : ''
                }
              >
                <Download className="mr-2 h-4 w-4" />
                Exportar Excel 102
              </Button>
            </div>

            <div
              className={
                hasSavedForm102
                  ? 'rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800'
                  : 'rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800'
              }
            >
              {hasSavedForm102
                ? `Declaración 102 ${form102.anio} guardada. El Excel se exportará con hoja resumen, trazabilidad y validación de casilleros.`
                : `No existe una declaración 102 guardada para ${form102.anio}. Guarda la declaración para habilitar la exportación Excel.`}
            </div>

            {form102Result ? (
              <>
                <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-5">
                  <MetricCard label="Base imponible 832" value={formatMoney(form102Result.resumen.baseImponible)} />
                  <MetricCard label="IR causado 839" value={formatMoney(form102Result.resumen.impuestoCausado)} />
                  <MetricCard label="Rebaja GP 828" value={formatMoney(form102Result.resumen.rebajaGastosPersonales)} />
                  <MetricCard label="Límite GP" value={formatMoney(form102Result.resumen.limiteGastosPersonales)} />
                  <MetricCard label="GP aplicado" value={formatMoney(form102Result.resumen.gastosPersonalesAplicados)} />
                  <MetricCard label="IR a pagar 868" value={formatMoney(form102Result.resumen.impuestoRentaPagar)} tone={form102Result.resumen.impuestoRentaPagar > 0 ? 'danger' : 'neutral'} />
                  <MetricCard label="Saldo a favor 869" value={formatMoney(form102Result.resumen.saldoFavorContribuyente)} tone={form102Result.resumen.saldoFavorContribuyente > 0 ? 'success' : 'neutral'} />
                </div>

                <div className="grid gap-4 lg:grid-cols-2">
                  <Card className="border-blue-100">
                    <CardHeader className="border-b border-blue-100 bg-blue-50/70 pb-3">
                      <CardTitle className="text-base">Casilleros principales 102</CardTitle>
                      <CardDescription>Balance, resultados y liquidación anual.</CardDescription>
                    </CardHeader>
                    <CardContent className="grid gap-2 text-sm md:grid-cols-2">
                      {[
                        ['349 Activo corriente', '349'],
                        ['439 Activo no corriente', '439'],
                        ['499 Total activos', '499'],
                        ['539 Pasivo corriente', '539'],
                        ['599 Total pasivos', '599'],
                        ['698 Patrimonio', '698'],
                        ['699 Pasivo + patrimonio', '699'],
                        ['6999 Total ingresos', '6999'],
                        ['751 Costos y gastos', '751'],
                        ['767 Cargas familiares', '767'],
                        ['773 Vivienda', '773'],
                        ['774 Salud', '774'],
                        ['775 Educación', '775'],
                        ['776 Alimentación', '776'],
                        ['777 Vestimenta', '777'],
                        ['796 Turismo', '796'],
                        ['797 Total gastos personales', '797'],
                        ['832 Base imponible', '832'],
                        ['839 IR causado', '839'],
                        ['845 Retenciones fuente', '845'],
                        ['850 Crédito años anteriores', '850'],
                        ['902 Total a pagar', '902'],
                      ].map(([label, code]) => (
                        <RowValue key={code} label={label} value={formatMoney(form102Result.casilleros[code] ?? 0)} />
                      ))}
                    </CardContent>
                  </Card>

                  <Card className="border-blue-100">
                    <CardHeader className="border-b border-blue-100 bg-blue-50/70 pb-3">
                      <CardTitle className="text-base">Validación tributaria</CardTitle>
                      <CardDescription>Tabla usada: {form102Result.taxTableYear}</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-2 text-sm">
                      {form102Result.validaciones.errores.length === 0 &&
                      form102Result.validaciones.advertencias.length === 0 ? (
                        <p className="text-green-700">Sin observaciones críticas para el cálculo automático.</p>
                      ) : (
                        <>
                          {form102Result.validaciones.errores.map((item) => (
                            <p key={`102-error-${item}`} className="text-red-700">{item}</p>
                          ))}
                          {form102Result.validaciones.advertencias.map((item) => (
                            <p key={`102-warning-${item}`} className="text-amber-700">{item}</p>
                          ))}
                        </>
                      )}
                    </CardContent>
                  </Card>
                </div>

                <Card className="overflow-hidden border-blue-100">
                  <CardHeader className="border-b border-blue-100 bg-blue-50/70">
                    <CardTitle className="text-base">Trazabilidad contable 102</CardTitle>
                    <CardDescription>Cuentas, ajustes y casilleros alimentados por el Formulario 102.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="overflow-x-auto rounded-md border">
                      <table className="w-full text-sm">
                        <thead className="bg-muted/50 text-left">
                          <tr>
                            <th className="px-3 py-2 font-semibold">Cuenta</th>
                            <th className="px-3 py-2 font-semibold">Nombre</th>
                            <th className="px-3 py-2 font-semibold">Destino</th>
                            <th className="px-3 py-2 font-semibold">Casilleros</th>
                            <th className="px-3 py-2 font-semibold">Asientos</th>
                            <th className="px-3 py-2 font-semibold">Valor</th>
                          </tr>
                        </thead>
                        <tbody>
                          {form102SourceDetails.length > 0 ? (
                            form102SourceDetails.map((item, index) => (
                              <tr key={`${item.target}-${item.code}-${index}`} className="border-t">
                                <td className="px-3 py-2 font-mono">{item.code}</td>
                                <td className="px-3 py-2">{item.name}</td>
                                <td className="px-3 py-2">
                                  <div className="font-medium">{item.targetLabel || item.target}</div>
                                  <div className="text-xs text-muted-foreground">
                                    {item.sourceKind === 'manual' ? 'Ajuste manual' : item.financialGroup}
                                  </div>
                                </td>
                                <td className="px-3 py-2">
                                  {(item.casilleros ?? []).length > 0 ? (
                                    <div className="flex flex-wrap gap-1">
                                      {(item.casilleros ?? []).map((casillero) => (
                                        <Badge key={`${item.target}-${item.code}-${casillero}`} variant="outline">
                                          {casillero}
                                        </Badge>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-muted-foreground">-</span>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-xs text-muted-foreground">
                                  {(item.entryIds ?? []).length > 0
                                    ? `${item.entryIds?.length ?? 0} asiento(s), ${item.lineCount ?? 0} linea(s)`
                                    : 'Manual'}
                                </td>
                                <td className="px-3 py-2 text-right font-medium">{formatMoney(item.amount)}</td>
                              </tr>
                            ))
                          ) : (
                            <tr>
                              <td colSpan={6} className="px-3 py-10 text-center text-muted-foreground">
                                Genera el formulario para ver la trazabilidad por cuenta.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              </>
            ) : (
              <Card className="border-dashed">
                <CardContent className="p-6 text-sm text-muted-foreground">
                  El cálculo tomará los asientos publicados del año fiscal, clasificará cuentas por grupo financiero y aplicará la tabla progresiva SRI configurada para el año.
                </CardContent>
              </Card>
            )}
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
        <Card className="overflow-hidden border-blue-100">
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
              <Card className="border-blue-100">
                <CardHeader className="border-b border-blue-100 bg-blue-50/70 pb-3">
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

              <Card className="border-blue-100">
                <CardHeader className="border-b border-blue-100 bg-blue-50/70 pb-3">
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
        <Card className="overflow-hidden border-blue-100">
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
              <Button
                type="button"
                variant="outline"
                onClick={loadAtsData}
                disabled={loadingAtsData || !companyId}
              >
                <BookCheck className="mr-2 h-4 w-4" />
                {loadingAtsData ? 'Cargando...' : 'Cargar desde sistema'}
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
      <header className="form-ribbon flex h-16 shrink-0 items-center justify-between border-b border-blue-100 px-6">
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
            <Card className="border-blue-100 bg-blue-50/30">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Dónde quedó integrado</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-muted-foreground">
                <p>• Formulario 104: módulo fiscal con salida a borradores contables.</p>
                <p>• Anticipo IR: módulo fiscal con ciclo completo de 4 asientos.</p>
                <p>• ATS: registro transaccional y exportación lista para SRI.</p>
              </CardContent>
            </Card>
            <Card className="border-blue-100 bg-blue-50/30">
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
            <Card className="border-blue-100 bg-blue-50/30">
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
      <Label className="flex min-h-10 items-end leading-5">{label}</Label>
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

function FieldBoolean({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex min-h-[76px] items-center gap-3 rounded-md border bg-background px-3 py-2 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 rounded border-border"
      />
      <span className="leading-5 text-foreground">{label}</span>
    </label>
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

