'use client';

import dynamic from 'next/dynamic';
import {
  Search,
  Plus,
  Filter,
  ListTree,
  List,
  BookCopy,
  Download,
  FileSpreadsheet,
  Upload,
  AlertCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FirestoreAccount } from './account-list';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { Skeleton } from '@/components/ui/skeleton';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { parseChartAccountRow } from '@/lib/chart-of-accounts-import';

const AccountTree = dynamic(
  () => import('./account-tree').then((mod) => mod.AccountTree),
  {
    ssr: false,
    loading: () => <Skeleton className="h-48 w-full" />,
  }
);

const AccountList = dynamic(
  () => import('./account-list').then((mod) => mod.AccountList),
  {
    ssr: false,
    loading: () => <Skeleton className="h-48 w-full" />,
  }
);

const initialStats = [
  { title: 'Total Cuentas', value: 0, color: 'text-foreground' },
  { title: 'Activos', value: 0, color: 'text-blue-500' },
  { title: 'Pasivos', value: 0, color: 'text-red-500' },
  { title: 'Patrimonio', value: 0, color: 'text-purple-500' },
  { title: 'Ingresos', value: 0, color: 'text-green-500' },
  { title: 'Gastos', value: 0, color: 'text-orange-500' },
];

const accountNatureGuide = [
  {
    title: 'Naturaleza deudora',
    description: 'Aumenta al Debe y disminuye al Haber.',
    items: ['Activo', 'Gasto', 'Costo de ventas', 'Descuento en ventas'],
  },
  {
    title: 'Naturaleza acreedora',
    description: 'Aumenta al Haber y disminuye al Debe.',
    items: ['Pasivo', 'Patrimonio', 'Ingreso', 'Depreciacion acumulada'],
  },
  {
    title: 'Cuentas reguladoras',
    description: 'Reducen la cuenta que regulan y suelen llevar naturaleza contraria.',
    items: ['Provision cuentas incobrables', 'Devolucion en ventas', 'Depreciacion acumulada'],
  },
];

const taxAccountGuide = [
  {
    title: 'IVA',
    items: [
      'IVA en compras o credito tributario',
      'IVA en ventas o IVA cobrado',
      'IVA por pagar al SRI',
    ],
  },
  {
    title: 'Retenciones',
    items: [
      'Retencion IR por pagar',
      'Retencion IR por cobrar',
      'Retencion IVA por pagar',
      'Retencion IVA por cobrar',
    ],
  },
  {
    title: 'Impuesto a la renta y otros',
    items: [
      'Gasto impuesto a la renta',
      'Impuesto a la renta por pagar',
      'Anticipo IR pagado',
      'Gasto ISD',
      'ICE pagado',
    ],
  },
];

type AccountTreeNode = FirestoreAccount & {
  children: AccountTreeNode[];
};

type ImportPreviewRow = {
  rowNumber: number;
  codigo: string;
  nombre: string;
  tipo: string;
  action: 'create' | 'update' | 'invalid';
  error?: string;
};

export default function PlanDeCuentasPage() {
  const [viewMode, setViewMode] = useState<'tree' | 'list'>('tree');
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<
    'ALL' | FirestoreAccount['type']
  >('ALL');
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [overwriteExisting, setOverwriteExisting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [previewRows, setPreviewRows] = useState<ImportPreviewRow[]>([]);
  const [previewErrors, setPreviewErrors] = useState<string[]>([]);
  const [validPreviewCount, setValidPreviewCount] = useState(0);
  const [accounts, setAccounts] = useState<FirestoreAccount[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { userProfile, user } = useAuth();
  const { toast } = useToast();

  const loadAccounts = useCallback(async () => {
    if (!userProfile?.activeCompanyId || !user) {
      setAccounts([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/plan-cuentas?companyId=${encodeURIComponent(userProfile.activeCompanyId)}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudo cargar el plan de cuentas.');
      }
      setAccounts((result?.cuentas ?? []) as FirestoreAccount[]);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al cargar',
        description: error.message || 'No se pudo cargar el plan de cuentas.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [toast, user, userProfile?.activeCompanyId]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const filteredAccounts = useMemo(() => {
    if (!accounts) return [];

    const normalizedSearch = searchTerm.trim().toLowerCase();

    return accounts.filter((account) => {
      const matchesSearch =
        normalizedSearch.length === 0 ||
        account.code.toLowerCase().includes(normalizedSearch) ||
        account.name.toLowerCase().includes(normalizedSearch);

      const matchesType =
        typeFilter === 'ALL' || account.type === typeFilter;

      return matchesSearch && matchesType;
    });
  }, [accounts, searchTerm, typeFilter]);

  const handleDeleteAccount = async (account: { code: string; name: string }) => {
    if (!userProfile?.activeCompanyId || !user) {
      return;
    }

    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/plan-cuentas/${account.code}?companyId=${encodeURIComponent(
          userProfile.activeCompanyId
        )}`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo eliminar la cuenta.');
      }

      toast({
        title: 'Cuenta eliminada',
        description: `${account.code} - ${account.name} fue eliminada correctamente.`,
      });
      await loadAccounts();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al eliminar',
        description: error.message || 'No se pudo eliminar la cuenta.',
      });
    }
  };

  const accountTree = useMemo(() => {
    if (!filteredAccounts.length) return [];

    const accountsMap = new Map<string, AccountTreeNode>(
      filteredAccounts.map((acc) => [acc.code, { ...acc, children: [] }])
    );
    const tree: AccountTreeNode[] = [];

    filteredAccounts.forEach((acc) => {
      if (acc.parentId && accountsMap.has(acc.parentId)) {
        accountsMap.get(acc.parentId)?.children.push(accountsMap.get(acc.code)!);
      } else {
        tree.push(accountsMap.get(acc.code)!);
      }
    });

    return tree;
  }, [filteredAccounts]);

  const existingAccountCodes = useMemo(
    () => new Set(accounts.map((account) => account.code)),
    [accounts]
  );

  const statsCalculated = useMemo(() => {
    if (isLoading || !accounts) return initialStats;
    return [
      {
        title: 'Total Cuentas',
        value: accounts.length,
        color: 'text-foreground',
      },
      {
        title: 'Activos',
        value: accounts.filter((a) => a.type === 'ASSET').length,
        color: 'text-blue-500',
      },
      {
        title: 'Pasivos',
        value: accounts.filter((a) => a.type === 'LIABILITY').length,
        color: 'text-red-500',
      },
      {
        title: 'Patrimonio',
        value: accounts.filter((a) => a.type === 'EQUITY').length,
        color: 'text-purple-500',
      },
      {
        title: 'Ingresos',
        value: accounts.filter((a) => a.type === 'INCOME').length,
        color: 'text-green-500',
      },
      {
        title: 'Gastos',
        value: accounts.filter((a) => a.type === 'EXPENSE').length,
        color: 'text-orange-500',
      },
    ];
  }, [accounts, isLoading]);

  const resetImportState = () => {
    setImportFile(null);
    setOverwriteExisting(false);
    setPreviewRows([]);
    setPreviewErrors([]);
    setValidPreviewCount(0);
    setIsPreviewing(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleFileSelection = async (file: File | null) => {
    setImportFile(file);
    setPreviewRows([]);
    setPreviewErrors([]);
    setValidPreviewCount(0);

    if (!file) return;

    setIsPreviewing(true);

    try {
      const XLSX = await import('xlsx');
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const sheetName =
        workbook.SheetNames.find((name) => name.toLowerCase() === 'plantilla') ??
        workbook.SheetNames[0];

      if (!sheetName) {
        throw new Error('El archivo no contiene hojas.');
      }

      const worksheet = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
        defval: '',
      });

      if (!rows.length) {
        throw new Error('El archivo está vacío.');
      }

      const seenCodes = new Set<string>();
      const nextPreviewRows: ImportPreviewRow[] = [];
      const nextErrors: string[] = [];
      let nextValidCount = 0;

      rows.forEach((row, index) => {
        const rowNumber = index + 2;
        const codigo = String(row.codigo ?? row.code ?? '').trim();
        const nombre = String(row.nombre ?? row.name ?? '').trim();
        const tipo = String(row.tipo ?? row.type ?? '').trim();
        const parsed = parseChartAccountRow(row, rowNumber);

        let error = parsed.error;
        if (!error && parsed.account && seenCodes.has(parsed.account.code)) {
          error = `Fila ${rowNumber}: el código ${parsed.account.code} está duplicado en el archivo.`;
        }

        if (parsed.account) {
          seenCodes.add(parsed.account.code);
        }

        if (error) {
          nextErrors.push(error);
        } else {
          nextValidCount += 1;
        }

        nextPreviewRows.push({
          rowNumber,
          codigo,
          nombre,
          tipo,
          action: error
            ? 'invalid'
            : existingAccountCodes.has(parsed.account?.code ?? '')
              ? 'update'
              : 'create',
          error,
        });
      });

      setPreviewRows(nextPreviewRows);
      setPreviewErrors(nextErrors);
      setValidPreviewCount(nextValidCount);
    } catch (error: any) {
      setPreviewErrors([error.message || 'No se pudo leer el archivo Excel.']);
      toast({
        variant: 'destructive',
        title: 'Archivo inválido',
        description: error.message || 'No se pudo leer el archivo Excel.',
      });
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleImportAccounts = async () => {
    if (!importFile) {
      toast({
        variant: 'destructive',
        title: 'Archivo requerido',
        description: 'Selecciona un archivo Excel antes de importar.',
      });
      return;
    }

    if (previewErrors.length > 0 || validPreviewCount === 0) {
      toast({
        variant: 'destructive',
        title: 'Corrige el archivo antes de importar',
        description: 'La vista previa detectó errores o no encontró cuentas válidas.',
      });
      return;
    }

    if (!userProfile?.activeCompanyId || !user) {
      toast({
        variant: 'destructive',
        title: 'Empresa no disponible',
        description: 'No hay una empresa activa para importar cuentas.',
      });
      return;
    }

    setIsImporting(true);

    try {
      const token = await user.getIdToken();
      const formData = new FormData();
      formData.append('file', importFile);
      formData.append('companyId', userProfile.activeCompanyId);
      formData.append('overwrite', String(overwriteExisting));

      const response = await fetch('/api/plan-cuentas/import', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      });

      const result = await response.json();

      if (!response.ok) {
        const details = Array.isArray(result.details) ? ` ${result.details.join(' ')}` : '';
        throw new Error((result.error || 'No se pudo importar el archivo.') + details);
      }

      toast({
        title: 'Importación completada',
        description: result.message,
      });

      resetImportState();
      setIsImportDialogOpen(false);
      await loadAccounts();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al importar',
        description: error.message || 'No se pudo importar el archivo.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="form-ribbon flex h-16 shrink-0 items-center justify-between border-b border-blue-100 px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Plan de Cuentas
            </h1>
            <p className="text-sm text-muted-foreground">
              Gestiona la estructura jerárquica de cuentas contables de tu
              empresa.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Dialog open={isImportDialogOpen} onOpenChange={setIsImportDialogOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" className="rounded-[3px]">
                <FileSpreadsheet className="mr-2 h-4 w-4" />
                Carga Masiva
              </Button>
            </DialogTrigger>
            <DialogContent className="flex max-h-[90vh] w-[min(92vw,56rem)] flex-col overflow-hidden p-0">
              <DialogHeader className="shrink-0 border-b px-6 py-4">
                <DialogTitle>Carga masiva de cuentas</DialogTitle>
                <DialogDescription>
                  Importa cuentas contables desde Excel y guárdalas directamente en el plan de cuentas de la empresa activa.
                </DialogDescription>
              </DialogHeader>

              <div className="flex-1 overflow-y-auto px-6 py-5">
              <div className="space-y-6">
                <div className="grid gap-4 lg:grid-cols-[1.1fr,0.9fr]">
                  <div className="rounded-lg border p-4">
                    <div className="mb-3 flex items-center gap-2">
                      <BookCopy className="h-4 w-4 text-primary" />
                      <div>
                        <p className="text-sm font-semibold">Naturaleza contable</p>
                        <p className="text-sm text-muted-foreground">
                          Usa la naturaleza correcta al crear o importar cuentas.
                        </p>
                      </div>
                    </div>
                    <div className="grid gap-3 md:grid-cols-3">
                      {accountNatureGuide.map((group) => (
                        <div key={group.title} className="rounded-md border bg-muted/20 p-3">
                          <p className="text-sm font-semibold">{group.title}</p>
                          <p className="mt-1 text-xs text-muted-foreground">{group.description}</p>
                          <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                            {group.items.map((item) => (
                              <li key={item}>• {item}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-lg border p-4">
                    <div className="mb-3 flex items-center gap-2">
                      <FileSpreadsheet className="h-4 w-4 text-primary" />
                      <div>
                        <p className="text-sm font-semibold">Cuentas tributarias sugeridas</p>
                        <p className="text-sm text-muted-foreground">
                          Base minima para IVA, retenciones, renta, ISD e ICE.
                        </p>
                      </div>
                    </div>
                    <div className="space-y-3">
                      {taxAccountGuide.map((group) => (
                        <div key={group.title} className="rounded-md border bg-muted/20 p-3">
                          <p className="text-sm font-semibold">{group.title}</p>
                          <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                            {group.items.map((item) => (
                              <li key={item}>• {item}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
                  <div className="mb-3 flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-semibold">Formato esperado del archivo</p>
                      <p>
                        Usa la plantilla Excel. La primera hoja debe contener estas columnas:
                        <span className="font-mono"> codigo</span>,
                        <span className="font-mono"> nombre</span>,
                        <span className="font-mono"> tipo</span>,
                        <span className="font-mono"> naturaleza</span>,
                        <span className="font-mono"> grupo_estado_financiero</span>,
                        <span className="font-mono"> codigo_padre</span>,
                        <span className="font-mono"> activa</span>,
                        <span className="font-mono"> acepta_movimientos</span>,
                        <span className="font-mono"> descripcion</span>.
                      </p>
                    </div>
                  </div>
                  <div className="overflow-x-auto rounded-md border border-blue-100 bg-white">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-left">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Columna</th>
                          <th className="px-3 py-2 font-semibold">Obligatoria</th>
                          <th className="px-3 py-2 font-semibold">Ejemplo</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-t">
                          <td className="px-3 py-2 font-mono">codigo</td>
                          <td className="px-3 py-2">Sí</td>
                          <td className="px-3 py-2">1101</td>
                        </tr>
                        <tr className="border-t">
                          <td className="px-3 py-2 font-mono">nombre</td>
                          <td className="px-3 py-2">Sí</td>
                          <td className="px-3 py-2">Banco Pichincha</td>
                        </tr>
                        <tr className="border-t">
                          <td className="px-3 py-2 font-mono">tipo</td>
                          <td className="px-3 py-2">Sí</td>
                          <td className="px-3 py-2">Activo</td>
                        </tr>
                        <tr className="border-t">
                          <td className="px-3 py-2 font-mono">naturaleza</td>
                          <td className="px-3 py-2">No*</td>
                          <td className="px-3 py-2">Deudora</td>
                        </tr>
                        <tr className="border-t">
                          <td className="px-3 py-2 font-mono">grupo_estado_financiero</td>
                          <td className="px-3 py-2">No*</td>
                          <td className="px-3 py-2">CURRENT_ASSET</td>
                        </tr>
                        <tr className="border-t">
                          <td className="px-3 py-2 font-mono">codigo_padre</td>
                          <td className="px-3 py-2">No</td>
                          <td className="px-3 py-2">1100</td>
                        </tr>
                        <tr className="border-t">
                          <td className="px-3 py-2 font-mono">activa</td>
                          <td className="px-3 py-2">No</td>
                          <td className="px-3 py-2">Sí</td>
                        </tr>
                        <tr className="border-t">
                          <td className="px-3 py-2 font-mono">acepta_movimientos</td>
                          <td className="px-3 py-2">No</td>
                          <td className="px-3 py-2">Sí</td>
                        </tr>
                        <tr className="border-t">
                          <td className="px-3 py-2 font-mono">descripcion</td>
                          <td className="px-3 py-2">No</td>
                          <td className="px-3 py-2">Cuenta bancaria principal</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-3 text-xs text-blue-700">
                    * Si no informas <span className="font-mono">naturaleza</span> o <span className="font-mono">grupo_estado_financiero</span>, el sistema asigna valores predeterminados según el tipo de cuenta.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    asChild
                    className="rounded-[3px] border border-[#1f6f43] bg-[#217346] text-white hover:bg-[#1b5e38]"
                  >
                    <a href="/plantillas/plan-de-cuentas-template.xlsx" download>
                      <Download className="mr-2 h-4 w-4" />
                      Descargar plantilla Excel
                    </a>
                  </Button>
                  <span className="text-sm text-muted-foreground">
                    La plantilla incluye una hoja de guía y una hoja lista para cargar.
                  </span>
                </div>

                <div className="space-y-3">
                  <Label htmlFor="plan-cuentas-file">Archivo Excel</Label>
                  <label
                    htmlFor="plan-cuentas-file"
                    className="group flex cursor-pointer items-center justify-between rounded-[5px] border border-input bg-background px-4 py-3 text-sm transition-colors hover:border-[#217346] hover:bg-[#f3fbf6]"
                  >
                    <span className="inline-flex items-center rounded-[3px] border border-[#217346]/30 bg-[#217346]/10 px-3 py-1 font-medium text-[#217346] transition-colors group-hover:bg-[#217346] group-hover:text-white">
                      Seleccionar archivo
                    </span>
                    <span className="ml-4 truncate text-muted-foreground group-hover:text-[#217346]">
                      {importFile ? importFile.name : 'Ningún archivo seleccionado'}
                    </span>
                  </label>
                  <Input
                    id="plan-cuentas-file"
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls"
                    className="hidden"
                    onChange={(event) => void handleFileSelection(event.target.files?.[0] ?? null)}
                  />
                  {importFile && (
                    <p className="text-sm text-muted-foreground">
                      Archivo seleccionado: <span className="font-medium text-foreground">{importFile.name}</span>
                    </p>
                  )}
                </div>

                {(isPreviewing || previewRows.length > 0 || previewErrors.length > 0) && (
                  <div className="space-y-4 rounded-lg border p-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold">Vista previa de importación</p>
                        <p className="text-sm text-muted-foreground">
                          {isPreviewing
                            ? 'Analizando archivo...'
                            : `${validPreviewCount} cuentas válidas y ${previewErrors.length} filas con error.`}
                        </p>
                      </div>
                      {previewErrors.length === 0 && previewRows.length > 0 && !isPreviewing && (
                        <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-medium text-green-700">
                          Archivo listo para importar
                        </span>
                      )}
                    </div>

                    {previewErrors.length > 0 && (
                      <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                        <p className="mb-2 font-medium">Errores detectados</p>
                        <ul className="space-y-1">
                          {previewErrors.slice(0, 5).map((error) => (
                            <li key={error}>{error}</li>
                          ))}
                        </ul>
                        {previewErrors.length > 5 && (
                          <p className="mt-2 text-xs">
                            Se encontraron {previewErrors.length} errores en total.
                          </p>
                        )}
                      </div>
                    )}

                    {previewRows.length > 0 && (
                      <>
                      <div className="overflow-x-auto rounded-md border">
                        <table className="w-full text-sm">
                          <thead className="bg-slate-50 text-left">
                            <tr>
                              <th className="px-3 py-2 font-semibold">Fila</th>
                              <th className="px-3 py-2 font-semibold">Código</th>
                              <th className="px-3 py-2 font-semibold">Nombre</th>
                              <th className="px-3 py-2 font-semibold">Tipo</th>
                              <th className="px-3 py-2 font-semibold">Acción</th>
                              <th className="px-3 py-2 font-semibold">Estado</th>
                            </tr>
                          </thead>
                          <tbody>
                            {previewRows.slice(0, 8).map((row) => (
                              <tr key={`${row.rowNumber}-${row.codigo}`} className="border-t">
                                <td className="px-3 py-2">{row.rowNumber}</td>
                                <td className="px-3 py-2 font-mono">{row.codigo || '-'}</td>
                                <td className="px-3 py-2">{row.nombre || '-'}</td>
                                <td className="px-3 py-2">{row.tipo || '-'}</td>
                                <td className="px-3 py-2">
                                  {row.action === 'invalid' ? (
                                    <span className="text-muted-foreground">-</span>
                                  ) : row.action === 'update' ? (
                                    <span
                                      className={
                                        overwriteExisting
                                          ? 'text-amber-700'
                                          : 'text-red-600'
                                      }
                                    >
                                      {overwriteExisting ? 'Actualizará' : 'Ya existe'}
                                    </span>
                                  ) : (
                                    <span className="text-blue-700">Creará</span>
                                  )}
                                </td>
                                <td className="px-3 py-2">
                                  {row.error ? (
                                    <span className="text-red-600">{row.error}</span>
                                  ) : (
                                    <span className="text-green-700">Válida</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <p className="mt-3 text-xs text-blue-700">
                        * Si no informas <span className="font-mono">naturaleza</span> o <span className="font-mono">grupo_estado_financiero</span>, el sistema asigna valores predeterminados según el tipo de cuenta.
                      </p>
                      </>
                    )}

                    {previewRows.length > 0 && !isPreviewing && (
                      <div className="flex flex-wrap gap-3 text-sm text-muted-foreground">
                        <span>
                          Nuevas:{' '}
                          <span className="font-medium text-foreground">
                            {previewRows.filter((row) => row.action === 'create').length}
                          </span>
                        </span>
                        <span>
                          Existentes:{' '}
                          <span className="font-medium text-foreground">
                            {previewRows.filter((row) => row.action === 'update').length}
                          </span>
                        </span>
                        <span>
                          Inválidas:{' '}
                          <span className="font-medium text-foreground">
                            {previewRows.filter((row) => row.action === 'invalid').length}
                          </span>
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex items-center gap-3 rounded-md border p-4">
                  <Checkbox
                    id="overwrite-existing"
                    checked={overwriteExisting}
                    onCheckedChange={(checked) => setOverwriteExisting(Boolean(checked))}
                  />
                  <div className="space-y-1">
                    <Label htmlFor="overwrite-existing">Sobrescribir cuentas existentes</Label>
                    <p className="text-sm text-muted-foreground">
                      Si una cuenta del archivo ya existe por código, se actualizará en lugar de detener la importación.
                    </p>
                  </div>
                </div>
              </div>
              </div>

              <DialogFooter className="shrink-0 border-t px-6 py-4">
                <Button
                  variant="outline"
                  onClick={() => {
                    resetImportState();
                    setIsImportDialogOpen(false);
                  }}
                >
                  Cancelar
                </Button>
                <Button
                  onClick={handleImportAccounts}
                  disabled={isImporting || !importFile || isPreviewing || previewErrors.length > 0 || validPreviewCount === 0}
                  className="bg-[#1e61f0] hover:bg-[#1e61f0]/90"
                >
                  <Upload className="mr-2 h-4 w-4" />
                  {isImporting ? 'Importando...' : 'Importar cuentas'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Button
            asChild
            className="bg-[#1e61f0] hover:bg-[#1e61f0]/90 rounded-[3px]"
          >
            <Link href="/plan-de-cuentas/nuevo">
              <Plus className="mr-2 h-4 w-4" />
              Nueva Cuenta
            </Link>
          </Button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-7xl space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
            {statsCalculated.map((stat) => (
              <Card key={stat.title} className="rounded-[5px] border-blue-100 bg-blue-50/30">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 p-4 pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    {stat.title}
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                  <div className={`text-2xl font-bold ${stat.color}`}>
                    {isLoading ? <Skeleton className="h-7 w-12" /> : stat.value}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="flex flex-col items-center gap-4 md:flex-row">
            <div className="relative w-full flex-grow">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
              <Input
                placeholder="Buscar por código o nombre..."
                className="w-full rounded-[5px] pl-10"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
              />
            </div>
            <div className="flex w-full flex-shrink-0 gap-4 md:w-auto">
              <div className="w-full md:w-[220px]">
                <Select
                  value={typeFilter}
                  onValueChange={(value) =>
                    setTypeFilter(value as 'ALL' | FirestoreAccount['type'])
                  }
                >
                  <SelectTrigger className="w-full rounded-[5px] text-muted-foreground">
                    <div className="flex items-center gap-2">
                      <Filter className="h-4 w-4" />
                      <SelectValue placeholder="Todos los tipos" />
                    </div>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Todos los tipos</SelectItem>
                    <SelectItem value="ASSET">Activo</SelectItem>
                    <SelectItem value="LIABILITY">Pasivo</SelectItem>
                    <SelectItem value="EQUITY">Patrimonio</SelectItem>
                    <SelectItem value="INCOME">Ingreso</SelectItem>
                    <SelectItem value="EXPENSE">Gasto</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex">
                <Button
                  variant="outline"
                  className="rounded-r-none rounded-l-[3px]"
                  onClick={() => setViewMode('tree')}
                  data-active={viewMode === 'tree'}
                >
                  <ListTree className="h-4 w-4 mr-2" />
                  Árbol
                </Button>
                <Button
                  variant="outline"
                  className="rounded-l-none rounded-r-[3px]"
                  onClick={() => setViewMode('list')}
                  data-active={viewMode === 'list'}
                >
                  <List className="h-4 w-4 mr-2" />
                  Lista
                </Button>
              </div>
            </div>
          </div>
          {isLoading ? (
            <Card className="rounded-[5px]">
              <CardContent className="p-8">
                <Skeleton className="h-48 w-full" />
              </CardContent>
            </Card>
          ) : accounts && accounts.length > 0 ? (
            filteredAccounts.length > 0 ? (
              <div className="rounded-[5px] border">
                {viewMode === 'tree' ? (
                  <AccountTree
                    accounts={accountTree}
                    onDelete={handleDeleteAccount}
                  />
                ) : (
                  <AccountList
                    accounts={filteredAccounts}
                    onDelete={handleDeleteAccount}
                  />
                )}
              </div>
            ) : (
              <Card className="rounded-[5px]">
                <CardContent className="flex flex-col items-center justify-center gap-4 p-8 text-center">
                  <BookCopy className="h-12 w-12 text-muted-foreground" />
                  <h3 className="text-xl font-semibold text-foreground">
                    No hay cuentas para los filtros seleccionados
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Ajusta el texto de búsqueda o cambia el tipo para volver a
                    ver resultados.
                  </p>
                  <Button
                    variant="outline"
                    className="rounded-[3px]"
                    onClick={() => {
                      setSearchTerm('');
                      setTypeFilter('ALL');
                    }}
                  >
                    Limpiar filtros
                  </Button>
                </CardContent>
              </Card>
            )
          ) : (
            <Card className="rounded-[5px]">
              <CardContent className="flex flex-col items-center justify-center gap-4 p-8 text-center">
                <BookCopy className="h-12 w-12 text-muted-foreground" />
                <h3 className="text-xl font-semibold text-foreground">
                  Tu plan de cuentas está vacío
                </h3>
                <p className="text-sm text-muted-foreground">
                  Al parecer hubo un problema al crear tu empresa. Por favor, intenta crear una nueva empresa.
                </p>
                <Button asChild className="rounded-[3px]">
                    <Link href="/empresas">
                        <Plus className="mr-2 h-4 w-4" />
                        Ir a Mis Empresas
                    </Link>
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      </main>
    </div>
  );
}

