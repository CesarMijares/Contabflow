'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock3,
  CopyPlus,
  Download,
  FileCheck2,
  FileSpreadsheet,
  Layers3,
  Pencil,
  Plus,
  Repeat,
  Save,
  Trash2,
  Undo2,
  XCircle,
} from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import {
  deleteJournalDraft,
  publishJournalDraft,
  reverseJournalEntry,
} from '@/services/accounting-service';

type JournalLine = {
  accountId: string;
  accountCode: string;
  accountName: string;
  debe: number;
  haber: number;
  detalle?: string;
};

type JournalEntry = {
  id: string;
  date: string;
  description: string;
  status: 'DRAFT' | 'POSTED' | 'REVERSED';
  ref?: { module?: string; operationId?: string };
  reference?: { module?: string; operationId?: string };
  totals?: { debe: number; haber: number };
  lineCount?: number;
  isBalanced?: boolean;
  validationErrors?: string[];
  draftLines?: JournalLine[];
};

type AccountingTemplate = {
  id: string;
  name: string;
  description: string;
  lines: JournalLine[];
  lineCount: number;
  totals: { debe: number; haber: number };
  sourceEntryId?: string | null;
};

type RecurringFrequency = 'BIWEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY';

type RecurringEntry = {
  id: string;
  name: string;
  description: string;
  frequency: RecurringFrequency;
  nextRunDate: string;
  isActive: boolean;
  lines: JournalLine[];
  lineCount: number;
  totals: { debe: number; haber: number };
};

type Account = {
  id: string;
  code: string;
  name: string;
  type: string;
  isActive: boolean;
  acceptsEntries?: boolean;
};

type ClosedPeriod = {
  id: string;
};

type InvoiceSource = {
  id: string;
  numero?: string;
  clienteNombre?: string;
  fechaEmision?: string;
  total?: number;
  estado?: string;
  estadoSRI?: string;
};

type CreditNoteSource = {
  id: string;
  numero?: string;
  clienteNombre?: string;
  fecha?: { seconds?: number } | Date | string;
  total?: number;
  estado?: string;
};

type ValidationIssue = {
  code:
    | 'UNBALANCED'
    | 'INACTIVE_ACCOUNT'
    | 'MISSING_ACCOUNT'
    | 'CLOSED_PERIOD'
    | 'MISSING_REFERENCE'
    | 'GROUP_ACCOUNT'
    | 'EMPTY_LINE'
    | 'FEW_LINES';
  label: string;
  detail: string;
  severity: 'error' | 'warning';
};

type ValidatedDraft = {
  entry: JournalEntry;
  issues: ValidationIssue[];
};

type AutomaticEntryStatus = 'pendiente' | 'contabilizado' | 'error';

type AutomaticEntry = {
  id: string;
  module: 'facturacion' | 'notas-credito' | 'tesoreria' | 'inventario' | 'produccion';
  description: string;
  sourceLabel: string;
  date: string;
  total: number;
  status: AutomaticEntryStatus;
  linkedEntryId?: string | null;
};

type TemplateSeed = {
  key: string;
  name: string;
  description: string;
  build: (accounts: Account[]) => { lines: JournalLine[]; missing: string[] };
};

const recurrenceLabels: Record<RecurringFrequency, string> = {
  BIWEEKLY: 'Quincenal',
  MONTHLY: 'Mensual',
  QUARTERLY: 'Trimestral',
  YEARLY: 'Anual',
};

const automaticModuleLabels: Record<AutomaticEntry['module'], string> = {
  facturacion: 'Facturación',
  'notas-credito': 'Notas de crédito',
  tesoreria: 'Tesorería',
  inventario: 'Inventario',
  produccion: 'Producción',
};

const formatMoney = (value = 0) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
  }).format(value);

const formatShortDate = (value: string) =>
  new Intl.DateTimeFormat('es-EC', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(`${value}T00:00:00`));

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const csvEscape = (value: string | number) => `"${String(value ?? '').replace(/"/g, '""')}"`;

const findAccount = (
  accounts: Account[],
  options: {
    include: string[];
    exclude?: string[];
    types?: string[];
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

const makeLine = (account: Account | null, detail: string, side: 'debe' | 'haber'): JournalLine => ({
  accountId: account?.id ?? '',
  accountCode: account?.code ?? '',
  accountName: account?.name ?? '',
  debe: side === 'debe' ? 0 : 0,
  haber: side === 'haber' ? 0 : 0,
  detalle: detail,
});

const templateSeeds: TemplateSeed[] = [
  {
    key: 'nomina',
    name: 'Nómina',
    description: 'Sueldos, aportes y pago neto al personal.',
    build: (accounts) => {
      const expense = findAccount(accounts, {
        include: ['sueldo'],
        types: ['EXPENSE'],
      }) ?? findAccount(accounts, { include: ['nomina'], types: ['EXPENSE'] });
      const payable = findAccount(accounts, {
        include: ['sueldos', 'pagar'],
        types: ['LIABILITY'],
      });
      const bank = findAccount(accounts, {
        include: ['banco'],
        types: ['ASSET'],
      }) ?? findAccount(accounts, { include: ['caja'], types: ['ASSET'] });

      const missing = [
        !expense && 'Gasto de nómina o sueldos',
        !payable && 'Sueldos por pagar',
        !bank && 'Bancos o caja',
      ].filter(Boolean) as string[];

      return {
        missing,
        lines: [
          makeLine(expense, 'Gasto de nómina del período', 'debe'),
          makeLine(payable, 'Obligación con el personal', 'haber'),
          makeLine(bank, 'Pago neto de nómina', 'haber'),
        ],
      };
    },
  },
  {
    key: 'depreciacion',
    name: 'Depreciación',
    description: 'Reconocimiento mensual del desgaste de activos fijos.',
    build: (accounts) => {
      const expense = findAccount(accounts, {
        include: ['depreciacion'],
        types: ['EXPENSE'],
      });
      const accumulated = findAccount(accounts, {
        include: ['depreciacion', 'acumulada'],
        types: ['ASSET'],
        allowGroup: true,
      });

      const missing = [
        !expense && 'Gasto por depreciación',
        !accumulated && 'Depreciación acumulada',
      ].filter(Boolean) as string[];

      return {
        missing,
        lines: [
          makeLine(expense, 'Depreciación del período', 'debe'),
          makeLine(accumulated, 'Depreciación acumulada del activo', 'haber'),
        ],
      };
    },
  },
  {
    key: 'provisiones',
    name: 'Provisiones',
    description: 'Registro de provisiones laborales o generales.',
    build: (accounts) => {
      const expense = findAccount(accounts, {
        include: ['provision'],
        types: ['EXPENSE'],
      }) ?? findAccount(accounts, { include: ['gasto'], types: ['EXPENSE'] });
      const liability = findAccount(accounts, {
        include: ['provision', 'pagar'],
        types: ['LIABILITY'],
      }) ?? findAccount(accounts, { include: ['provision'], types: ['LIABILITY'] });

      const missing = [
        !expense && 'Gasto de provisión',
        !liability && 'Provisión por pagar',
      ].filter(Boolean) as string[];

      return {
        missing,
        lines: [
          makeLine(expense, 'Constitución de provisión', 'debe'),
          makeLine(liability, 'Pasivo por provisión', 'haber'),
        ],
      };
    },
  },
  {
    key: 'cierre-mensual',
    name: 'Cierre mensual',
    description: 'Cierre de ingresos y gastos contra resultado del ejercicio.',
    build: (accounts) => {
      const income = findAccount(accounts, {
        include: ['ingreso'],
        types: ['INCOME'],
        allowGroup: true,
      });
      const expense = findAccount(accounts, {
        include: ['gasto'],
        types: ['EXPENSE'],
        allowGroup: true,
      });
      const result = findAccount(accounts, {
        include: ['resultado'],
        types: ['EQUITY'],
      }) ?? findAccount(accounts, { include: ['utilidad'], types: ['EQUITY'] });

      const missing = [
        !income && 'Cuenta de ingresos',
        !expense && 'Cuenta de gastos',
        !result && 'Resultado del ejercicio o utilidades',
      ].filter(Boolean) as string[];

      return {
        missing,
        lines: [
          makeLine(income, 'Cierre de ingresos del mes', 'debe'),
          makeLine(expense, 'Cierre de gastos del mes', 'haber'),
          makeLine(result, 'Resultado del ejercicio', 'haber'),
        ],
      };
    },
  },
  {
    key: 'apertura-ejercicio',
    name: 'Apertura de ejercicio',
    description: 'Saldos iniciales de apertura del nuevo período fiscal.',
    build: (accounts) => {
      const cash = findAccount(accounts, { include: ['caja'], types: ['ASSET'] })
        ?? findAccount(accounts, { include: ['banco'], types: ['ASSET'] });
      const receivable = findAccount(accounts, {
        include: ['cobrar'],
        types: ['ASSET'],
      });
      const equity = findAccount(accounts, {
        include: ['capital'],
        types: ['EQUITY'],
      }) ?? findAccount(accounts, { include: ['patrimonio'], types: ['EQUITY'] });

      const missing = [
        !cash && 'Caja o bancos',
        !receivable && 'Cuentas por cobrar',
        !equity && 'Capital o patrimonio',
      ].filter(Boolean) as string[];

      return {
        missing,
        lines: [
          makeLine(cash, 'Saldo inicial de caja o bancos', 'debe'),
          makeLine(receivable, 'Saldo inicial de cuentas por cobrar', 'debe'),
          makeLine(equity, 'Contrapartida de apertura', 'haber'),
        ],
      };
    },
  },
  {
    key: 'ajustes-inventario',
    name: 'Ajustes de inventario',
    description: 'Regularización por diferencia de inventario o costo.',
    build: (accounts) => {
      const inventory = findAccount(accounts, {
        include: ['inventario'],
        types: ['ASSET'],
      });
      const cost = findAccount(accounts, {
        include: ['costo', 'venta'],
        types: ['EXPENSE'],
      }) ?? findAccount(accounts, { include: ['ajuste', 'inventario'], types: ['EXPENSE'] });

      const missing = [
        !inventory && 'Inventario',
        !cost && 'Costo de ventas o ajuste de inventario',
      ].filter(Boolean) as string[];

      return {
        missing,
        lines: [
          makeLine(cost, 'Ajuste por consumo o merma', 'debe'),
          makeLine(inventory, 'Salida de inventario', 'haber'),
        ],
      };
    },
  },
  {
    key: 'impuestos',
    name: 'Impuestos',
    description: 'Pago o provisión de IVA, retenciones u otros impuestos.',
    build: (accounts) => {
      const taxExpense = findAccount(accounts, {
        include: ['impuesto'],
        types: ['EXPENSE'],
      }) ?? findAccount(accounts, { include: ['tribut'], types: ['EXPENSE'] });
      const taxPayable = findAccount(accounts, {
        include: ['iva', 'pagar'],
        types: ['LIABILITY'],
      }) ?? findAccount(accounts, { include: ['impuesto', 'pagar'], types: ['LIABILITY'] });
      const bank = findAccount(accounts, {
        include: ['banco'],
        types: ['ASSET'],
      }) ?? findAccount(accounts, { include: ['caja'], types: ['ASSET'] });

      const missing = [
        !taxExpense && 'Gasto o cuenta de impuestos',
        !taxPayable && 'IVA o impuesto por pagar',
        !bank && 'Bancos o caja',
      ].filter(Boolean) as string[];

      return {
        missing,
        lines: [
          makeLine(taxExpense, 'Reconocimiento del impuesto', 'debe'),
          makeLine(taxPayable, 'Obligación tributaria', 'haber'),
          makeLine(bank, 'Pago del impuesto', 'haber'),
        ],
      };
    },
  },
];

const buildDraftIssues = (
  entry: JournalEntry,
  accountsMap: Map<string, Account>,
  closedPeriods: Set<string>
): ValidationIssue[] => {
  const issues: ValidationIssue[] = [];
  const lines = entry.draftLines ?? [];
  const reference = entry.ref ?? entry.reference;

  if ((entry.lineCount ?? lines.length) < 2) {
    issues.push({
      code: 'FEW_LINES',
      label: 'Partidas insuficientes',
      detail: 'El borrador debe tener al menos dos partidas.',
      severity: 'error',
    });
  }

  const totalDebe = Number(entry.totals?.debe ?? 0);
  const totalHaber = Number(entry.totals?.haber ?? 0);
  if (!entry.isBalanced || Math.abs(totalDebe - totalHaber) > 0.001) {
    issues.push({
      code: 'UNBALANCED',
      label: 'Asiento descuadrado',
      detail: `Debe ${formatMoney(totalDebe)} vs Haber ${formatMoney(totalHaber)}.`,
      severity: 'error',
    });
  }

  if (!reference?.module || !reference?.operationId) {
    issues.push({
      code: 'MISSING_REFERENCE',
      label: 'Referencia faltante',
      detail: 'El borrador no tiene módulo ni identificador de operación de referencia.',
      severity: 'warning',
    });
  }

  if (entry.date && closedPeriods.has(entry.date.slice(0, 7))) {
    issues.push({
      code: 'CLOSED_PERIOD',
      label: 'Período cerrado',
      detail: `El período ${entry.date.slice(0, 7)} está marcado como cerrado.`,
      severity: 'error',
    });
  }

  lines.forEach((line, index) => {
    if (!line.accountId) {
      issues.push({
        code: 'EMPTY_LINE',
        label: 'Cuenta faltante',
        detail: `La línea ${index + 1} no tiene cuenta contable seleccionada.`,
        severity: 'error',
      });
      return;
    }

    const account = accountsMap.get(line.accountId);
    if (!account) {
      issues.push({
        code: 'MISSING_ACCOUNT',
        label: 'Cuenta inexistente',
        detail: `La línea ${index + 1} referencia una cuenta que ya no existe en el plan de cuentas.`,
        severity: 'error',
      });
      return;
    }

    if (account.isActive === false) {
      issues.push({
        code: 'INACTIVE_ACCOUNT',
        label: 'Cuenta inactiva',
        detail: `La cuenta ${account.code} ${account.name} está inactiva.`,
        severity: 'error',
      });
    }

    if (account.acceptsEntries === false) {
      issues.push({
        code: 'GROUP_ACCOUNT',
        label: 'Cuenta de grupo',
        detail: `La cuenta ${account.code} ${account.name} no acepta movimientos.`,
        severity: 'error',
      });
    }
  });

  for (const message of entry.validationErrors ?? []) {
    if (!issues.some((issue) => issue.detail === message)) {
      issues.push({
        code: 'UNBALANCED',
        label: 'Validación registrada',
        detail: message,
        severity: 'error',
      });
    }
  }

  return issues;
};

const downloadCsv = (filename: string, rows: string[][]) => {
  const csv = rows.map((row) => row.map(csvEscape).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};

export default function AsientosPage() {
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const activeCompanyId = userProfile?.activeCompanyId;

  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [chartAccounts, setChartAccounts] = useState<Account[]>([]);
  const [closedPeriods, setClosedPeriods] = useState<ClosedPeriod[]>([]);
  const [invoices, setInvoices] = useState<InvoiceSource[]>([]);
  const [creditNotes, setCreditNotes] = useState<CreditNoteSource[]>([]);
  const [loadingWorkbench, setLoadingWorkbench] = useState(true);
  const [templates, setTemplates] = useState<AccountingTemplate[]>([]);
  const [recurringEntries, setRecurringEntries] = useState<RecurringEntry[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(true);
  const [loadingRecurring, setLoadingRecurring] = useState(true);
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [reversingId, setReversingId] = useState<string | null>(null);
  const [bulkActionLoading, setBulkActionLoading] = useState<string | null>(null);

  const [selectedDraftIds, setSelectedDraftIds] = useState<string[]>([]);
  const [selectedAutomaticIds, setSelectedAutomaticIds] = useState<string[]>([]);

  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateDescription, setTemplateDescription] = useState('');
  const [selectedDraftForTemplate, setSelectedDraftForTemplate] = useState<JournalEntry | null>(null);
  const [editingTemplate, setEditingTemplate] = useState<AccountingTemplate | null>(null);
  const [seedGeneratingKey, setSeedGeneratingKey] = useState<string | null>(null);

  const [recurringDialogOpen, setRecurringDialogOpen] = useState(false);
  const [editingRecurring, setEditingRecurring] = useState<RecurringEntry | null>(null);
  const [recurringName, setRecurringName] = useState('');
  const [recurringDescription, setRecurringDescription] = useState('');
  const [recurringFrequency, setRecurringFrequency] = useState<RecurringFrequency>('MONTHLY');
  const [recurringNextRunDate, setRecurringNextRunDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [recurringTemplateId, setRecurringTemplateId] = useState('');

  const [validationDialogOpen, setValidationDialogOpen] = useState(false);
  const [validationTarget, setValidationTarget] = useState<ValidatedDraft | null>(null);

  const loadWorkbench = useCallback(async () => {
    if (!activeCompanyId || !user) {
      setEntries([]);
      setChartAccounts([]);
      setClosedPeriods([]);
      setInvoices([]);
      setCreditNotes([]);
      setLoadingWorkbench(false);
      return;
    }

    try {
      setLoadingWorkbench(true);
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/accounting/workbench?companyId=${encodeURIComponent(activeCompanyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo cargar el centro de asientos.');
      }
      setEntries((result?.entries ?? []) as JournalEntry[]);
      setChartAccounts((result?.accounts ?? []) as Account[]);
      setClosedPeriods((result?.closedPeriods ?? []) as ClosedPeriod[]);
      setInvoices((result?.invoices ?? []) as InvoiceSource[]);
      setCreditNotes((result?.creditNotes ?? []) as CreditNoteSource[]);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo cargar el centro de asientos.',
      });
    } finally {
      setLoadingWorkbench(false);
    }
  }, [activeCompanyId, toast, user]);

  const loadTemplates = useCallback(async () => {
    if (!activeCompanyId || !user) {
      setTemplates([]);
      setLoadingTemplates(false);
      return;
    }

    try {
      setLoadingTemplates(true);
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/accounting/templates?companyId=${encodeURIComponent(activeCompanyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudieron cargar las plantillas.');
      }
      setTemplates(result);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudieron cargar las plantillas.',
      });
    } finally {
      setLoadingTemplates(false);
    }
  }, [activeCompanyId, toast, user]);

  const loadRecurring = useCallback(async () => {
    if (!activeCompanyId || !user) {
      setRecurringEntries([]);
      setLoadingRecurring(false);
      return;
    }

    try {
      setLoadingRecurring(true);
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/accounting/recurring?companyId=${encodeURIComponent(activeCompanyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudieron cargar los recurrentes.');
      }
      setRecurringEntries(result);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudieron cargar los recurrentes.',
      });
    } finally {
      setLoadingRecurring(false);
    }
  }, [activeCompanyId, toast, user]);

  useEffect(() => {
    void loadWorkbench();
    void loadTemplates();
    void loadRecurring();
  }, [loadWorkbench, loadTemplates, loadRecurring]);

  useEffect(() => {
    setSelectedDraftIds([]);
  }, [entries]);

  const loadingEntries = loadingWorkbench;
  const loadingAccounts = loadingWorkbench;

  const drafts = useMemo(
    () => (entries ?? []).filter((entry) => entry.status === 'DRAFT'),
    [entries]
  );

  const postedEntries = useMemo(
    () => (entries ?? []).filter((entry) => entry.status === 'POSTED'),
    [entries]
  );

  const accountsMap = useMemo(
    () => new Map((chartAccounts ?? []).map((account) => [account.id, account])),
    [chartAccounts]
  );

  const closedPeriodsSet = useMemo(
    () => new Set((closedPeriods ?? []).map((period) => period.id)),
    [closedPeriods]
  );

  const validatedDrafts = useMemo<ValidatedDraft[]>(
    () =>
      drafts.map((entry) => ({
        entry,
        issues: buildDraftIssues(entry, accountsMap, closedPeriodsSet),
      })),
    [drafts, accountsMap, closedPeriodsSet]
  );

  const errorEntries = useMemo(
    () => validatedDrafts.filter((draft) => draft.issues.some((issue) => issue.severity === 'error')),
    [validatedDrafts]
  );

  const totalDraftAmount = useMemo(
    () => drafts.reduce((sum, entry) => sum + Number(entry.totals?.debe ?? 0), 0),
    [drafts]
  );

  const selectedDrafts = useMemo(
    () => drafts.filter((draft) => selectedDraftIds.includes(draft.id)),
    [drafts, selectedDraftIds]
  );

  const draftIssueMap = useMemo(
    () => new Map(validatedDrafts.map((item) => [item.entry.id, item.issues])),
    [validatedDrafts]
  );

  const automaticEntries = useMemo<AutomaticEntry[]>(() => {
    const results: AutomaticEntry[] = [];
    const seen = new Set<string>();

    const pushAutomatic = (entry: AutomaticEntry) => {
      if (seen.has(entry.id)) return;
      seen.add(entry.id);
      results.push(entry);
    };

    postedEntries.forEach((entry) => {
      const moduleName = entry.ref?.module ?? entry.reference?.module;
      const operationId = entry.ref?.operationId ?? entry.reference?.operationId;

      const mappedModule: AutomaticEntry['module'] | null =
        moduleName === 'facturacion' || moduleName === 'billing_physical'
          ? 'facturacion'
          : moduleName === 'notas-credito'
            ? 'notas-credito'
            : moduleName === 'tesoreria'
              ? 'tesoreria'
              : moduleName === 'inventario'
                ? 'inventario'
                : moduleName === 'produccion'
                  ? 'produccion'
                  : null;

      if (!mappedModule) return;

      pushAutomatic({
        id: `posted-${entry.id}`,
        module: mappedModule,
        description: entry.description,
        sourceLabel: operationId || entry.id,
        date: entry.date,
        total: Number(entry.totals?.debe ?? 0),
        status: 'contabilizado',
        linkedEntryId: entry.id,
      });
    });

    (invoices ?? []).forEach((invoice) => {
      const linkedEntry = postedEntries.find((entry) => {
        const moduleName = entry.ref?.module ?? entry.reference?.module;
        const operationId = entry.ref?.operationId ?? entry.reference?.operationId;
        return (
          (moduleName === 'facturacion' || moduleName === 'billing_physical') &&
          [invoice.id, invoice.numero].includes(operationId)
        );
      });

      if (linkedEntry) {
        return;
      }

      pushAutomatic({
        id: `invoice-${invoice.id}`,
        module: 'facturacion',
        description: `Factura ${invoice.numero || invoice.id} de ${invoice.clienteNombre || 'cliente sin nombre'}`,
        sourceLabel: invoice.numero || invoice.id,
        date: invoice.fechaEmision || new Date().toISOString().slice(0, 10),
        total: Number(invoice.total ?? 0),
        status:
          invoice.estadoSRI === 'Anulado' || invoice.estado === 'Anulada' ? 'error' : 'pendiente',
        linkedEntryId: null,
      });
    });

    (creditNotes ?? []).forEach((note) => {
      const linkedEntry = postedEntries.find((entry) => {
        const moduleName = entry.ref?.module ?? entry.reference?.module;
        const operationId = entry.ref?.operationId ?? entry.reference?.operationId;
        return moduleName === 'notas-credito' && [note.id, note.numero].includes(operationId);
      });

      if (linkedEntry) {
        return;
      }

      const noteDate =
        typeof note.fecha === 'string'
          ? note.fecha.slice(0, 10)
          : note.fecha instanceof Date
            ? note.fecha.toISOString().slice(0, 10)
            : note.fecha?.seconds
              ? new Date(note.fecha.seconds * 1000).toISOString().slice(0, 10)
              : new Date().toISOString().slice(0, 10);

      pushAutomatic({
        id: `credit-${note.id}`,
        module: 'notas-credito',
        description: `Nota de crédito ${note.numero || note.id} de ${note.clienteNombre || 'cliente sin nombre'}`,
        sourceLabel: note.numero || note.id,
        date: noteDate,
        total: Number(note.total ?? 0),
        status: note.estado === 'anulada' ? 'error' : 'pendiente',
        linkedEntryId: null,
      });
    });

    return results.sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [creditNotes, invoices, postedEntries]);

  const selectedAutomaticEntries = useMemo(
    () => automaticEntries.filter((entry) => selectedAutomaticIds.includes(entry.id)),
    [automaticEntries, selectedAutomaticIds]
  );

  const toggleDraftSelection = (draftId: string, checked: boolean) => {
    setSelectedDraftIds((current) =>
      checked ? Array.from(new Set([...current, draftId])) : current.filter((id) => id !== draftId)
    );
  };

  const toggleAutomaticSelection = (entryId: string, checked: boolean) => {
    setSelectedAutomaticIds((current) =>
      checked ? Array.from(new Set([...current, entryId])) : current.filter((id) => id !== entryId)
    );
  };

  const openDraftValidation = (draft: JournalEntry) => {
    setValidationTarget({
      entry: draft,
      issues: draftIssueMap.get(draft.id) ?? [],
    });
    setValidationDialogOpen(true);
  };

  const openCreateTemplate = (draft: JournalEntry) => {
    setSelectedDraftForTemplate(draft);
    setEditingTemplate(null);
    setTemplateName(draft.description || `Plantilla ${draft.id}`);
    setTemplateDescription(draft.description || '');
    setTemplateDialogOpen(true);
  };

  const openEditTemplate = (template: AccountingTemplate) => {
    setSelectedDraftForTemplate(null);
    setEditingTemplate(template);
    setTemplateName(template.name);
    setTemplateDescription(template.description || '');
    setTemplateDialogOpen(true);
  };

  const saveTemplate = async () => {
    if (!activeCompanyId || !user) return;

    const lines = editingTemplate?.lines ?? selectedDraftForTemplate?.draftLines ?? [];

    if (!templateName.trim() || !lines.length) {
      toast({
        variant: 'destructive',
        title: 'Datos incompletos',
        description: 'La plantilla necesita nombre y líneas contables.',
      });
      return;
    }

    try {
      const token = await user.getIdToken();
      const endpoint = editingTemplate
        ? `/api/accounting/templates/${editingTemplate.id}`
        : '/api/accounting/templates';
      const method = editingTemplate ? 'PATCH' : 'POST';

      const response = await fetch(endpoint, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId: activeCompanyId,
          name: templateName.trim(),
          description: templateDescription.trim(),
          lines,
          sourceEntryId: selectedDraftForTemplate?.id ?? editingTemplate?.sourceEntryId ?? null,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo guardar la plantilla.');
      }

      toast({
        title: 'Plantilla guardada',
        description: 'La plantilla contable quedó disponible para reutilizarla.',
      });

      setTemplateDialogOpen(false);
      setEditingTemplate(null);
      setSelectedDraftForTemplate(null);
      setTemplateName('');
      setTemplateDescription('');
      await loadTemplates();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo guardar la plantilla.',
      });
    }
  };

  const createSeedTemplate = async (seed: TemplateSeed) => {
    if (!activeCompanyId || !user) return;

    try {
      setSeedGeneratingKey(seed.key);
      const token = await user.getIdToken();
      const { lines, missing } = seed.build(chartAccounts ?? []);

      if (missing.length > 0) {
        throw new Error(
          `Faltan cuentas para ${seed.name}: ${missing.join(', ')}.`
        );
      }

      const response = await fetch('/api/accounting/templates', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId: activeCompanyId,
          name: seed.name,
          description: seed.description,
          lines,
          sourceEntryId: null,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo crear la plantilla predefinida.');
      }

      toast({
        title: 'Plantilla creada',
        description: `${seed.name} quedó disponible en el catálogo de plantillas.`,
      });
      await loadTemplates();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo generar la plantilla',
        description: error.message || 'Revisa el plan de cuentas antes de generar la plantilla.',
      });
    } finally {
      setSeedGeneratingKey(null);
    }
  };

  const deleteTemplate = async (templateId: string) => {
    if (!activeCompanyId || !user) return;

    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/accounting/templates/${templateId}?companyId=${encodeURIComponent(activeCompanyId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo eliminar la plantilla.');
      }
      await loadTemplates();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo eliminar la plantilla.',
      });
    }
  };

  const openCreateRecurring = () => {
    setEditingRecurring(null);
    setRecurringName('');
    setRecurringDescription('');
    setRecurringFrequency('MONTHLY');
    setRecurringNextRunDate(new Date().toISOString().slice(0, 10));
    setRecurringTemplateId(templates[0]?.id ?? '');
    setRecurringDialogOpen(true);
  };

  const openEditRecurring = (recurring: RecurringEntry) => {
    setEditingRecurring(recurring);
    setRecurringName(recurring.name);
    setRecurringDescription(recurring.description || '');
    setRecurringFrequency(recurring.frequency);
    setRecurringNextRunDate(recurring.nextRunDate);
    setRecurringTemplateId('');
    setRecurringDialogOpen(true);
  };

  const saveRecurring = async () => {
    if (!activeCompanyId || !user) return;

    const selectedTemplate = templates.find((template) => template.id === recurringTemplateId);
    const lines = editingRecurring?.lines ?? selectedTemplate?.lines ?? [];

    if (!recurringName.trim() || !recurringNextRunDate || !lines.length) {
      toast({
        variant: 'destructive',
        title: 'Datos incompletos',
        description: 'Selecciona una plantilla y completa los datos del recurrente.',
      });
      return;
    }

    try {
      const token = await user.getIdToken();
      const endpoint = editingRecurring
        ? `/api/accounting/recurring/${editingRecurring.id}`
        : '/api/accounting/recurring';
      const method = editingRecurring ? 'PATCH' : 'POST';

      const response = await fetch(endpoint, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId: activeCompanyId,
          name: recurringName.trim(),
          description: recurringDescription.trim(),
          frequency: recurringFrequency,
          nextRunDate: recurringNextRunDate,
          lines,
          isActive: editingRecurring?.isActive ?? true,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo guardar el recurrente.');
      }

      toast({
        title: 'Recurrente guardado',
        description: 'El asiento recurrente quedó configurado.',
      });

      setRecurringDialogOpen(false);
      await loadRecurring();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo guardar el recurrente.',
      });
    }
  };

  const deleteRecurring = async (recurringId: string) => {
    if (!activeCompanyId || !user) return;

    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/accounting/recurring/${recurringId}?companyId=${encodeURIComponent(activeCompanyId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo eliminar el recurrente.');
      }
      await loadRecurring();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo eliminar el recurrente.',
      });
    }
  };

  const handlePublishDraft = async (draftId: string) => {
    if (!activeCompanyId) return;
    try {
      setPublishingId(draftId);
      await publishJournalDraft(activeCompanyId, draftId);
      toast({
        title: 'Borrador publicado',
        description: 'El asiento fue contabilizado correctamente.',
      });
      await loadWorkbench();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al publicar',
        description: error.message || 'No se pudo publicar el borrador.',
      });
    } finally {
      setPublishingId(null);
    }
  };

  const handleDeleteDraft = async (draftId: string) => {
    if (!activeCompanyId) return;
    try {
      setDeletingId(draftId);
      await deleteJournalDraft(activeCompanyId, draftId);
      setSelectedDraftIds((current) => current.filter((id) => id !== draftId));
      toast({
        title: 'Borrador eliminado',
        description: 'El borrador fue eliminado correctamente.',
      });
      await loadWorkbench();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al eliminar',
        description: error.message || 'No se pudo eliminar el borrador.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleReverseEntry = async (entryId: string) => {
    if (!activeCompanyId) return;
    try {
      setReversingId(entryId);
      await reverseJournalEntry({ companyId: activeCompanyId, entryId });
      toast({
        title: 'Asiento revertido',
        description: 'Se registró el asiento de reverso correctamente.',
      });
      await loadWorkbench();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al revertir',
        description: error.message || 'No se pudo revertir el asiento.',
      });
    } finally {
      setReversingId(null);
    }
  };

  const publishSelectedDrafts = async () => {
    if (!activeCompanyId || selectedDraftIds.length === 0) return;

    try {
      setBulkActionLoading('publish');
      let success = 0;
      const failures: string[] = [];

      for (const draftId of selectedDraftIds) {
        try {
          const issues = draftIssueMap.get(draftId) ?? [];
          if (issues.some((issue) => issue.severity === 'error')) {
            failures.push(draftId);
            continue;
          }
          await publishJournalDraft(activeCompanyId, draftId);
          success += 1;
        } catch {
          failures.push(draftId);
        }
      }

      setSelectedDraftIds([]);
      await loadWorkbench();
      toast({
        title: 'Publicación masiva finalizada',
        description:
          failures.length > 0
            ? `Se publicaron ${success} borradores y ${failures.length} quedaron pendientes por error.`
            : `Se publicaron ${success} borradores.`,
      });
    } finally {
      setBulkActionLoading(null);
    }
  };

  const deleteSelectedDrafts = async () => {
    if (!activeCompanyId || selectedDraftIds.length === 0) return;

    try {
      setBulkActionLoading('delete');
      let success = 0;
      for (const draftId of selectedDraftIds) {
        try {
          await deleteJournalDraft(activeCompanyId, draftId);
          success += 1;
        } catch {
          // Continue with remaining drafts.
        }
      }
      setSelectedDraftIds([]);
      await loadWorkbench();
      toast({
        title: 'Eliminación masiva finalizada',
        description: `Se eliminaron ${success} borradores.`,
      });
    } finally {
      setBulkActionLoading(null);
    }
  };

  const exportSelectedDrafts = () => {
    const source = selectedDrafts.length > 0 ? selectedDrafts : drafts;
    downloadCsv(
      'asientos-borradores.csv',
      [
        ['ID', 'Fecha', 'Descripción', 'Partidas', 'Debe', 'Haber', 'Balanceado', 'Estado'],
        ...source.map((draft) => [
          draft.id,
          draft.date,
          draft.description,
          String(draft.lineCount ?? draft.draftLines?.length ?? 0),
          String(draft.totals?.debe ?? 0),
          String(draft.totals?.haber ?? 0),
          draft.isBalanced ? 'Sí' : 'No',
          draftIssueMap.get(draft.id)?.length ? 'Con observaciones' : 'Listo',
        ]),
      ]
    );
  };

  const reverseSelectedAutomatic = async () => {
    if (!activeCompanyId || selectedAutomaticEntries.length === 0) return;

    const reversible = selectedAutomaticEntries.filter(
      (entry) => entry.status === 'contabilizado' && entry.linkedEntryId
    );

    if (reversible.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Sin asientos reversables',
        description: 'Selecciona asientos automáticos ya contabilizados para reversarlos.',
      });
      return;
    }

    try {
      setBulkActionLoading('reverse');
      let success = 0;
      for (const entry of reversible) {
        try {
          await reverseJournalEntry({ companyId: activeCompanyId, entryId: entry.linkedEntryId! });
          success += 1;
        } catch {
          // Continue with remaining items.
        }
      }
      setSelectedAutomaticIds([]);
      await loadWorkbench();
      toast({
        title: 'Reversión masiva finalizada',
        description: `Se revirtieron ${success} asientos automáticos.`,
      });
    } finally {
      setBulkActionLoading(null);
    }
  };

  const exportAutomaticEntries = () => {
    const source = selectedAutomaticEntries.length > 0 ? selectedAutomaticEntries : automaticEntries;
    downloadCsv(
      'asientos-automaticos.csv',
      [
        ['Origen', 'Módulo', 'Fecha', 'Descripción', 'Total', 'Estado', 'Asiento'],
        ...source.map((entry) => [
          entry.sourceLabel,
          automaticModuleLabels[entry.module],
          entry.date,
          entry.description,
          String(entry.total),
          entry.status,
          entry.linkedEntryId ?? '',
        ]),
      ]
    );
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold">Asientos</h1>
            <p className="text-sm text-muted-foreground">
              Borradores, plantillas, recurrentes, automáticos y centro de validación.
            </p>
          </div>
        </div>
        <Button asChild className="rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90">
          <Link href="/libro-diario/nuevo">
            <Plus className="mr-2 h-4 w-4" />
            Nuevo Asiento
          </Link>
        </Button>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-7xl space-y-6">
          <div className="grid gap-4 md:grid-cols-5">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Borradores</CardTitle>
              </CardHeader>
              <CardContent className="flex items-center justify-between">
                <span className="text-2xl font-bold">{drafts.length}</span>
                <Badge variant="secondary">{formatMoney(totalDraftAmount)}</Badge>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Plantillas</CardTitle>
              </CardHeader>
              <CardContent className="flex items-center justify-between">
                <span className="text-2xl font-bold">{templates.length}</span>
                <Layers3 className="h-5 w-5 text-muted-foreground" />
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Recurrentes</CardTitle>
              </CardHeader>
              <CardContent className="flex items-center justify-between">
                <span className="text-2xl font-bold">{recurringEntries.length}</span>
                <Repeat className="h-5 w-5 text-muted-foreground" />
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Automáticos</CardTitle>
              </CardHeader>
              <CardContent className="flex items-center justify-between">
                <span className="text-2xl font-bold">{automaticEntries.length}</span>
                <Bot className="h-5 w-5 text-muted-foreground" />
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Errores detectados</CardTitle>
              </CardHeader>
              <CardContent className="flex items-center justify-between">
                <span className="text-2xl font-bold text-red-600">{errorEntries.length}</span>
                <AlertTriangle className="h-5 w-5 text-red-600" />
              </CardContent>
            </Card>
          </div>

          <Tabs defaultValue="drafts" className="space-y-4">
            <TabsList className="grid w-full grid-cols-5">
              <TabsTrigger value="drafts">Borradores</TabsTrigger>
              <TabsTrigger value="templates">Plantillas</TabsTrigger>
              <TabsTrigger value="recurring">Recurrentes</TabsTrigger>
              <TabsTrigger value="automatic">Automáticos</TabsTrigger>
              <TabsTrigger value="errors">Validación</TabsTrigger>
            </TabsList>

            <TabsContent value="drafts">
              <Card>
                <CardHeader>
                  <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div>
                      <CardTitle>Borradores de asientos</CardTitle>
                      <CardDescription>
                        Asientos no publicados, con validación previa, edición, publicación y eliminación.
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        onClick={exportSelectedDrafts}
                        disabled={drafts.length === 0}
                      >
                        <Download className="mr-2 h-4 w-4" />
                        Exportar
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => void deleteSelectedDrafts()}
                        disabled={selectedDraftIds.length === 0 || bulkActionLoading !== null}
                      >
                        <Trash2 className="mr-2 h-4 w-4" />
                        Eliminar varios
                      </Button>
                      <Button
                        onClick={() => void publishSelectedDrafts()}
                        disabled={selectedDraftIds.length === 0 || bulkActionLoading !== null}
                      >
                        <FileCheck2 className="mr-2 h-4 w-4" />
                        Publicar varios
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  {loadingEntries || loadingAccounts ? (
                    <div className="py-10 text-center text-muted-foreground">Cargando borradores...</div>
                  ) : drafts.length > 0 ? (
                    <div className="overflow-x-auto rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-12">
                              <Checkbox
                                checked={selectedDraftIds.length === drafts.length && drafts.length > 0}
                                onCheckedChange={(checked) =>
                                  setSelectedDraftIds(checked ? drafts.map((draft) => draft.id) : [])
                                }
                              />
                            </TableHead>
                            <TableHead>Fecha</TableHead>
                            <TableHead>Descripción</TableHead>
                            <TableHead>Partidas</TableHead>
                            <TableHead>Total</TableHead>
                            <TableHead>Validación</TableHead>
                            <TableHead className="text-right">Acciones</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {drafts.map((draft) => {
                            const issues = draftIssueMap.get(draft.id) ?? [];
                            const hasErrors = issues.some((issue) => issue.severity === 'error');
                            return (
                              <TableRow key={draft.id}>
                                <TableCell>
                                  <Checkbox
                                    checked={selectedDraftIds.includes(draft.id)}
                                    onCheckedChange={(checked) =>
                                      toggleDraftSelection(draft.id, Boolean(checked))
                                    }
                                  />
                                </TableCell>
                                <TableCell>{formatShortDate(draft.date)}</TableCell>
                                <TableCell>
                                  <div className="space-y-1">
                                    <p className="font-medium">{draft.description}</p>
                                    <p className="font-mono text-xs text-muted-foreground">{draft.id}</p>
                                  </div>
                                </TableCell>
                                <TableCell>{draft.lineCount ?? draft.draftLines?.length ?? 0}</TableCell>
                                <TableCell>{formatMoney(draft.totals?.debe ?? 0)}</TableCell>
                                <TableCell>
                                  {issues.length === 0 ? (
                                    <Badge className="bg-green-100 text-green-800">Listo</Badge>
                                  ) : hasErrors ? (
                                    <Badge className="bg-red-100 text-red-800">
                                      {issues.length} error(es)
                                    </Badge>
                                  ) : (
                                    <Badge className="bg-amber-100 text-amber-800">
                                      {issues.length} observación(es)
                                    </Badge>
                                  )}
                                </TableCell>
                                <TableCell className="text-right">
                                  <div className="flex justify-end gap-2">
                                    <Button variant="outline" size="sm" onClick={() => openDraftValidation(draft)}>
                                      <CheckCircle2 className="mr-2 h-4 w-4" />
                                      Validar
                                    </Button>
                                    <Button variant="outline" size="sm" asChild>
                                      <Link href={`/libro-diario/nuevo?draft=${draft.id}`}>
                                        <Pencil className="mr-2 h-4 w-4" />
                                        Editar
                                      </Link>
                                    </Button>
                                    <Button variant="outline" size="sm" onClick={() => openCreateTemplate(draft)}>
                                      <Save className="mr-2 h-4 w-4" />
                                      Plantilla
                                    </Button>
                                    <Button
                                      size="sm"
                                      onClick={() => void handlePublishDraft(draft.id)}
                                      disabled={publishingId === draft.id || hasErrors}
                                    >
                                      <FileCheck2 className="mr-2 h-4 w-4" />
                                      {publishingId === draft.id ? 'Publicando...' : 'Publicar'}
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="text-destructive"
                                      onClick={() => void handleDeleteDraft(draft.id)}
                                      disabled={deletingId === draft.id}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </div>
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                  ) : (
                    <div className="rounded-md border py-12 text-center text-muted-foreground">
                      No hay borradores guardados.
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="templates">
              <div className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle>Catálogo sugerido de plantillas</CardTitle>
                    <CardDescription>
                      Genera plantillas predefinidas usando tu plan de cuentas actual. Incluye plantillas operativas y tributarias; si falta una cuenta clave, el sistema te lo dirá antes de crearla.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {templateSeeds.map((seed) => (
                      <div key={seed.key} className="rounded-md border p-4">
                        <div className="mb-3 space-y-1">
                          <p className="font-medium">{seed.name}</p>
                          <p className="text-sm text-muted-foreground">{seed.description}</p>
                        </div>
                        <Button
                          className="w-full"
                          variant="outline"
                          onClick={() => void createSeedTemplate(seed)}
                          disabled={seedGeneratingKey !== null}
                        >
                          <FileSpreadsheet className="mr-2 h-4 w-4" />
                          {seedGeneratingKey === seed.key ? 'Generando...' : 'Crear plantilla'}
                        </Button>
                      </div>
                    ))}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Plantillas contables</CardTitle>
                    <CardDescription>
                      Nómina, depreciación, provisiones, cierre, apertura, ajustes e impuestos, más IVA, retenciones, renta, ISD e ICE.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {loadingTemplates ? (
                      <div className="py-10 text-center text-muted-foreground">Cargando plantillas...</div>
                    ) : templates.length > 0 ? (
                      <div className="overflow-x-auto rounded-md border">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Nombre</TableHead>
                              <TableHead>Descripción</TableHead>
                              <TableHead>Partidas</TableHead>
                              <TableHead>Total</TableHead>
                              <TableHead className="text-right">Acciones</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {templates.map((template) => (
                              <TableRow key={template.id}>
                                <TableCell className="font-medium">{template.name}</TableCell>
                                <TableCell>{template.description || 'Sin descripción'}</TableCell>
                                <TableCell>{template.lineCount}</TableCell>
                                <TableCell>{formatMoney(template.totals?.debe ?? 0)}</TableCell>
                                <TableCell className="text-right">
                                  <div className="flex justify-end gap-2">
                                    <Button variant="outline" size="sm" asChild>
                                      <Link href={`/libro-diario/nuevo?template=${template.id}`}>
                                        <CopyPlus className="mr-2 h-4 w-4" />
                                        Usar
                                      </Link>
                                    </Button>
                                    <Button variant="outline" size="sm" onClick={() => openEditTemplate(template)}>
                                      <Pencil className="mr-2 h-4 w-4" />
                                      Editar
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="text-destructive"
                                      onClick={() => void deleteTemplate(template.id)}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </div>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    ) : (
                      <div className="rounded-md border py-12 text-center text-muted-foreground">
                        Aún no hay plantillas. Puedes generarlas desde el catálogo o guardarlas desde un borrador.
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            <TabsContent value="recurring">
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <CardTitle>Asientos recurrentes</CardTitle>
                      <CardDescription>
                        Frecuencias mensual, quincenal, trimestral y anual con próxima fecha de ejecución.
                      </CardDescription>
                    </div>
                    <Button onClick={openCreateRecurring}>
                      <Plus className="mr-2 h-4 w-4" />
                      Nuevo recurrente
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  {loadingRecurring ? (
                    <div className="py-10 text-center text-muted-foreground">Cargando recurrentes...</div>
                  ) : recurringEntries.length > 0 ? (
                    <div className="overflow-x-auto rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Nombre</TableHead>
                            <TableHead>Frecuencia</TableHead>
                            <TableHead>Próxima ejecución</TableHead>
                            <TableHead>Estado</TableHead>
                            <TableHead className="text-right">Acciones</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {recurringEntries.map((entry) => (
                            <TableRow key={entry.id}>
                              <TableCell>
                                <div className="font-medium">{entry.name}</div>
                                <div className="text-xs text-muted-foreground">{entry.description}</div>
                              </TableCell>
                              <TableCell>{recurrenceLabels[entry.frequency] ?? entry.frequency}</TableCell>
                              <TableCell>{formatShortDate(entry.nextRunDate)}</TableCell>
                              <TableCell>
                                {entry.isActive ? (
                                  <Badge className="bg-green-100 text-green-800">Activo</Badge>
                                ) : (
                                  <Badge variant="secondary">Pausado</Badge>
                                )}
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="flex justify-end gap-2">
                                  <Button variant="outline" size="sm" asChild>
                                    <Link href={`/libro-diario/nuevo?recurring=${entry.id}`}>
                                      <Clock3 className="mr-2 h-4 w-4" />
                                      Usar ahora
                                    </Link>
                                  </Button>
                                  <Button variant="outline" size="sm" onClick={() => openEditRecurring(entry)}>
                                    <Pencil className="mr-2 h-4 w-4" />
                                    Editar
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="text-destructive"
                                    onClick={() => void deleteRecurring(entry.id)}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  ) : (
                    <div className="rounded-md border py-12 text-center text-muted-foreground">
                      No hay asientos recurrentes configurados.
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="automatic">
              <Card>
                <CardHeader>
                  <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                    <div>
                      <CardTitle>Asientos automáticos pendientes</CardTitle>
                      <CardDescription>
                        Origen por facturación, notas de crédito, tesorería, inventario y producción, con estado pendiente, contabilizado o error.
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        onClick={exportAutomaticEntries}
                        disabled={automaticEntries.length === 0}
                      >
                        <Download className="mr-2 h-4 w-4" />
                        Exportar
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => void reverseSelectedAutomatic()}
                        disabled={selectedAutomaticIds.length === 0 || bulkActionLoading !== null}
                      >
                        <Undo2 className="mr-2 h-4 w-4" />
                        Reversar lote
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  {loadingEntries ? (
                    <div className="py-10 text-center text-muted-foreground">Cargando asientos automáticos...</div>
                  ) : automaticEntries.length > 0 ? (
                    <div className="overflow-x-auto rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-12">
                              <Checkbox
                                checked={
                                  selectedAutomaticIds.length === automaticEntries.length &&
                                  automaticEntries.length > 0
                                }
                                onCheckedChange={(checked) =>
                                  setSelectedAutomaticIds(
                                    checked ? automaticEntries.map((entry) => entry.id) : []
                                  )
                                }
                              />
                            </TableHead>
                            <TableHead>Origen</TableHead>
                            <TableHead>Módulo</TableHead>
                            <TableHead>Fecha</TableHead>
                            <TableHead>Total</TableHead>
                            <TableHead>Estado</TableHead>
                            <TableHead className="text-right">Acciones</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {automaticEntries.map((entry) => (
                            <TableRow key={entry.id}>
                              <TableCell>
                                <Checkbox
                                  checked={selectedAutomaticIds.includes(entry.id)}
                                  onCheckedChange={(checked) =>
                                    toggleAutomaticSelection(entry.id, Boolean(checked))
                                  }
                                />
                              </TableCell>
                              <TableCell>
                                <div className="space-y-1">
                                  <p className="font-medium">{entry.sourceLabel}</p>
                                  <p className="text-xs text-muted-foreground">{entry.description}</p>
                                </div>
                              </TableCell>
                              <TableCell>
                                <Badge variant="outline">
                                  <Bot className="mr-2 h-3 w-3" />
                                  {automaticModuleLabels[entry.module]}
                                </Badge>
                              </TableCell>
                              <TableCell>{formatShortDate(entry.date)}</TableCell>
                              <TableCell>{formatMoney(entry.total)}</TableCell>
                              <TableCell>
                                {entry.status === 'contabilizado' ? (
                                  <Badge className="bg-green-100 text-green-800">Contabilizado</Badge>
                                ) : entry.status === 'error' ? (
                                  <Badge className="bg-red-100 text-red-800">Error</Badge>
                                ) : (
                                  <Badge className="bg-amber-100 text-amber-800">Pendiente</Badge>
                                )}
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="flex justify-end gap-2">
                                  {entry.linkedEntryId ? (
                                    <Button variant="outline" size="sm" asChild>
                                      <Link href={`/libro-diario/${entry.linkedEntryId}`}>
                                        <CheckCircle2 className="mr-2 h-4 w-4" />
                                        Ver asiento
                                      </Link>
                                    </Button>
                                  ) : null}
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => void handleReverseEntry(entry.linkedEntryId!)}
                                    disabled={
                                      !entry.linkedEntryId ||
                                      entry.status !== 'contabilizado' ||
                                      reversingId === entry.linkedEntryId
                                    }
                                  >
                                    <Undo2 className="mr-2 h-4 w-4" />
                                    {reversingId === entry.linkedEntryId ? 'Revirtiendo...' : 'Reversar'}
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  ) : (
                    <div className="rounded-md border py-12 text-center text-muted-foreground">
                      Aún no hay asientos automáticos identificados.
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="errors">
              <Card>
                <CardHeader>
                  <CardTitle>Centro de validación</CardTitle>
                  <CardDescription>
                    Descuadres, cuenta inactiva, inexistente, período cerrado y referencia faltante.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {loadingEntries || loadingAccounts ? (
                    <div className="py-10 text-center text-muted-foreground">Validando borradores...</div>
                  ) : errorEntries.length > 0 ? (
                    <div className="space-y-4">
                      {errorEntries.map(({ entry, issues }) => (
                        <div key={entry.id} className="rounded-md border p-4">
                          <div className="mb-3 flex items-start justify-between gap-4">
                            <div>
                              <p className="font-medium">{entry.description}</p>
                              <p className="text-xs text-muted-foreground">
                                {entry.id} · {formatShortDate(entry.date)}
                              </p>
                            </div>
                            <Button variant="outline" size="sm" asChild>
                              <Link href={`/libro-diario/nuevo?draft=${entry.id}`}>
                                <Pencil className="mr-2 h-4 w-4" />
                                Corregir
                              </Link>
                            </Button>
                          </div>
                          <div className="space-y-2">
                            {issues.map((issue) => (
                              <div
                                key={`${entry.id}-${issue.code}-${issue.detail}`}
                                className="flex items-start gap-3 rounded-md border bg-muted/30 p-3"
                              >
                                {issue.severity === 'error' ? (
                                  <XCircle className="mt-0.5 h-4 w-4 text-red-600" />
                                ) : (
                                  <AlertTriangle className="mt-0.5 h-4 w-4 text-amber-600" />
                                )}
                                <div>
                                  <p className="text-sm font-medium">{issue.label}</p>
                                  <p className="text-sm text-muted-foreground">{issue.detail}</p>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-md border py-12 text-center text-muted-foreground">
                      No se detectaron errores en borradores.
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>
      </main>

      <Dialog open={templateDialogOpen} onOpenChange={setTemplateDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingTemplate ? 'Editar plantilla contable' : 'Guardar como plantilla'}
            </DialogTitle>
            <DialogDescription>
              Define un nombre reutilizable para este asiento.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="template-name">Nombre</Label>
              <Input
                id="template-name"
                value={templateName}
                onChange={(event) => setTemplateName(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="template-description">Descripción</Label>
              <Textarea
                id="template-description"
                rows={4}
                value={templateDescription}
                onChange={(event) => setTemplateDescription(event.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTemplateDialogOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={() => void saveTemplate()}>Guardar plantilla</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={recurringDialogOpen} onOpenChange={setRecurringDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingRecurring ? 'Editar asiento recurrente' : 'Nuevo asiento recurrente'}
            </DialogTitle>
            <DialogDescription>
              Programa una estructura contable basada en una plantilla existente.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="recurring-name">Nombre</Label>
              <Input
                id="recurring-name"
                value={recurringName}
                onChange={(event) => setRecurringName(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="recurring-description">Descripción</Label>
              <Textarea
                id="recurring-description"
                rows={3}
                value={recurringDescription}
                onChange={(event) => setRecurringDescription(event.target.value)}
              />
            </div>
            {!editingRecurring && (
              <div className="space-y-2">
                <Label>Plantilla base</Label>
                <Select value={recurringTemplateId} onValueChange={setRecurringTemplateId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecciona una plantilla" />
                  </SelectTrigger>
                  <SelectContent>
                    {templates.map((template) => (
                      <SelectItem key={template.id} value={template.id}>
                        {template.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label>Frecuencia</Label>
                <Select
                  value={recurringFrequency}
                  onValueChange={(value) => setRecurringFrequency(value as RecurringFrequency)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="BIWEEKLY">Quincenal</SelectItem>
                    <SelectItem value="MONTHLY">Mensual</SelectItem>
                    <SelectItem value="QUARTERLY">Trimestral</SelectItem>
                    <SelectItem value="YEARLY">Anual</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Próxima ejecución</Label>
                <Input
                  type="date"
                  value={recurringNextRunDate}
                  onChange={(event) => setRecurringNextRunDate(event.target.value)}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRecurringDialogOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={() => void saveRecurring()}>Guardar recurrente</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={validationDialogOpen} onOpenChange={setValidationDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Validación del borrador</DialogTitle>
            <DialogDescription>
              {validationTarget?.entry.description || 'Sin borrador seleccionado'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {validationTarget?.issues.length ? (
              validationTarget.issues.map((issue) => (
                <div
                  key={`${issue.code}-${issue.detail}`}
                  className="flex items-start gap-3 rounded-md border p-3"
                >
                  {issue.severity === 'error' ? (
                    <XCircle className="mt-0.5 h-4 w-4 text-red-600" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-4 w-4 text-amber-600" />
                  )}
                  <div>
                    <p className="text-sm font-medium">{issue.label}</p>
                    <p className="text-sm text-muted-foreground">{issue.detail}</p>
                  </div>
                </div>
              ))
            ) : (
              <div className="rounded-md border bg-green-50 p-4 text-sm text-green-800">
                El borrador no tiene observaciones y está listo para publicarse.
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setValidationDialogOpen(false)}>
              Cerrar
            </Button>
            {validationTarget ? (
              <Button asChild>
                <Link href={`/libro-diario/nuevo?draft=${validationTarget.entry.id}`}>
                  <Pencil className="mr-2 h-4 w-4" />
                  Editar borrador
                </Link>
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

