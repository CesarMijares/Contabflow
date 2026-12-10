'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Book,
  Calendar as CalendarIcon,
  Plus,
  X,
  FileCheck2,
  AlertCircle,
  Info,
  TriangleAlert,
  Loader2,
} from 'lucide-react';
import { Calendar } from '@/components/ui/calendar';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { Separator } from '@/components/ui/separator';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { useAuth } from '@/contexts/auth-context';
import {
  postJournalEntry,
  publishJournalDraft,
  saveJournalDraft,
} from '@/services/accounting-service';
import { useToast } from '@/hooks/use-toast';

type Partida = {
  id: number;
  accountId: string;
  accountCode: string;
  accountName: string;
  debe: number;
  haber: number;
  detalle: string;
  centroCostoId?: string;
};

type FirestoreAccount = {
  id: string;
  code: string;
  name: string;
  type?: string;
  nature?: 'DEBIT' | 'CREDIT' | 'deudora' | 'acreedora' | string | null;
  isActive: boolean;
  acceptsEntries?: boolean;
};

type AvailableAccount = {
  value: string;
  label: string;
  name: string;
  nature: 'DEBIT' | 'CREDIT';
};

type SourceLine = {
  accountId: string;
  accountCode: string;
  accountName: string;
  debe: number;
  haber: number;
  detalle?: string;
  centroCostoId?: string;
};

type EntrySource = {
  id: string;
  date?: string;
  description?: string;
  ref?: { module?: string; operationId?: string };
  reference?: { module?: string; operationId?: string };
  draftLines?: SourceLine[];
  lines?: SourceLine[];
  name?: string;
};

function normalizeAccountNature(account: FirestoreAccount): 'DEBIT' | 'CREDIT' {
  const explicitNature = String(account.nature ?? '').trim().toLowerCase();
  if (['debit', 'deudora', 'debito', 'débito', 'debe'].includes(explicitNature)) {
    return 'DEBIT';
  }
  if (['credit', 'acreedora', 'credito', 'crédito', 'haber'].includes(explicitNature)) {
    return 'CREDIT';
  }

  const type = String(account.type ?? '').trim().toUpperCase();
  if (['LIABILITY', 'EQUITY', 'INCOME'].includes(type)) return 'CREDIT';
  if (['ASSET', 'EXPENSE', 'COST'].includes(type)) return 'DEBIT';

  const firstDigit = String(account.code ?? '').trim().charAt(0);
  return ['2', '3', '4'].includes(firstDigit) ? 'CREDIT' : 'DEBIT';
}

export default function NuevoAsientoPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const activeCompanyId = userProfile?.activeCompanyId;
  const amountInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const [date, setDate] = useState<Date | undefined>(new Date());
  const [descripcion, setDescripcion] = useState('');
  const [referencia, setReferencia] = useState('');
  const [currentDraftId, setCurrentDraftId] = useState<string | null>(null);
  const [sourceMode, setSourceMode] = useState<'draft' | 'template' | 'recurring' | 'new'>('new');
  const [isLoadingSource, setIsLoadingSource] = useState(false);
  const [openComboboxId, setOpenComboboxId] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [rawAccounts, setRawAccounts] = useState<FirestoreAccount[]>([]);
  const [isLoadingAccounts, setIsLoadingAccounts] = useState(true);
  const [centros, setCentros] = useState<Array<{ id: string; code: string; name: string; active: boolean }>>([]);
  const [centroObligatorio, setCentroObligatorio] = useState(false);
  const [partidas, setPartidas] = useState<Partida[]>([
    {
      id: 1,
      accountId: '',
      accountCode: '',
      accountName: '',
      debe: 0,
      haber: 0,
      detalle: '',
    },
    {
      id: 2,
      accountId: '',
      accountCode: '',
      accountName: '',
      debe: 0,
      haber: 0,
      detalle: '',
    },
  ]);

  useEffect(() => {
    const loadAccounts = async () => {
      if (!activeCompanyId || !user) {
        setRawAccounts([]);
        setIsLoadingAccounts(false);
        return;
      }

      setIsLoadingAccounts(true);
      try {
        const token = await user.getIdToken();
        const response = await fetch(`/api/plan-cuentas?companyId=${encodeURIComponent(activeCompanyId)}`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        const result = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(result?.error || 'No se pudo cargar el plan de cuentas.');
        }
        setRawAccounts((result?.cuentas ?? []) as FirestoreAccount[]);
      } catch (error: any) {
        toast({
          variant: 'destructive',
          title: 'Error al cargar cuentas',
          description: error.message || 'No se pudo cargar el plan de cuentas.',
        });
      } finally {
        setIsLoadingAccounts(false);
      }
    };

    void loadAccounts();
  }, [activeCompanyId, toast, user]);

  const cuentasDisponibles = useMemo<AvailableAccount[]>(
    () =>
      (rawAccounts ?? [])
        .filter((account) => account.isActive && account.acceptsEntries !== false)
        .map((account) => ({
          value: account.code,
          label: `${account.code} - ${account.name}`,
          name: account.name,
          nature: normalizeAccountNature(account),
        })),
    [rawAccounts]
  );

  const cuentasDisponiblesMap = useMemo(
    () => new Map(cuentasDisponibles.map((cuenta) => [cuenta.value, cuenta])),
    [cuentasDisponibles]
  );

  // Centros de costo: solo se piden en líneas de ingresos y gastos (ítem 42).
  const tipoPorCuenta = useMemo(() => new Map(rawAccounts.map((cuenta) => [cuenta.id, String(cuenta.type ?? '')])), [rawAccounts]);
  const esDeResultados = (accountId: string) => ['INCOME', 'EXPENSE'].includes(tipoPorCuenta.get(accountId) ?? '');
  useEffect(() => {
    const companyId = userProfile?.activeCompanyId;
    if (!companyId) return;
    (async () => {
      try {
        const { initializeFirebase } = await import('@/firebase/init');
        const token = await initializeFirebase().auth.currentUser?.getIdToken();
        if (!token) return;
        const res = await fetch(`/api/centros-costo?companyId=${encodeURIComponent(companyId)}`, { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) return;
        const data = await res.json();
        setCentros(data.centers ?? []);
        setCentroObligatorio(Boolean(data.required));
      } catch {
        // Sin centros de costo el asiento se registra igual.
      }
    })();
  }, [userProfile?.activeCompanyId]);

  const getPreferredAmountField = (accountCode: string): 'debe' | 'haber' => {
    const account = cuentasDisponiblesMap.get(accountCode);
    return account?.nature === 'CREDIT' ? 'haber' : 'debe';
  };

  const focusAmountField = (partidaId: number, field: 'debe' | 'haber') => {
    window.setTimeout(() => {
      const input = amountInputRefs.current[`${partidaId}-${field}`];
      input?.focus();
      input?.select();
    }, 0);
  };

  const focusPreferredAmountField = (partidaId: number, accountCode: string) => {
    focusAmountField(partidaId, getPreferredAmountField(accountCode));
  };

  useEffect(() => {
    const draftId = searchParams.get('draft');
    const templateId = searchParams.get('template');
    const recurringId = searchParams.get('recurring');

    if (!activeCompanyId || (!draftId && !templateId && !recurringId)) {
      return;
    }

    const sourceType = draftId ? 'draft' : templateId ? 'template' : 'recurring';
    const sourceId = draftId ?? templateId ?? recurringId;

    if (!sourceId) {
      return;
    }

    const loadSource = async () => {
      try {
        setIsLoadingSource(true);
        const { initializeFirebase } = await import('@/firebase/init');
        const { auth } = initializeFirebase();
        const currentUser = auth.currentUser;

        if (!currentUser) {
          throw new Error('Usuario no autenticado');
        }

        const token = await currentUser.getIdToken();
        const basePath =
          sourceType === 'draft'
            ? `/api/accounting/drafts/${sourceId}`
            : sourceType === 'template'
              ? `/api/accounting/templates/${sourceId}`
              : `/api/accounting/recurring/${sourceId}`;

        const response = await fetch(
          `${basePath}?companyId=${encodeURIComponent(activeCompanyId)}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );
        const result = await response.json();

        if (!response.ok) {
          throw new Error(result.error || 'No se pudo cargar la fuente del asiento.');
        }

        const source = result as EntrySource;
        const sourceLines = source.draftLines ?? source.lines ?? [];

        setDate(source.date ? new Date(`${source.date}T00:00:00`) : new Date());
        setDescripcion(source.description ?? source.name ?? '');
        setReferencia(source.ref?.operationId ?? source.reference?.operationId ?? '');
        setPartidas(
          (sourceLines.length > 0 ? sourceLines : []).map((line, index) => ({
            id: Date.now() + index,
            accountId: line.accountId || line.accountCode || '',
            accountCode: line.accountCode || '',
            accountName: line.accountName || '',
            debe: Number(line.debe || 0),
            haber: Number(line.haber || 0),
            detalle: line.detalle || '',
            centroCostoId: line.centroCostoId || '',
          }))
        );
        setCurrentDraftId(sourceType === 'draft' ? source.id : null);
        setSourceMode(sourceType);
      } catch (error: any) {
        toast({
          variant: 'destructive',
          title: 'Error al cargar',
          description: error.message || 'No se pudo cargar el asiento solicitado.',
        });
      } finally {
        setIsLoadingSource(false);
      }
    };

    void loadSource();
  }, [activeCompanyId, searchParams, toast]);

  const handlePartidaChange = (id: number, field: keyof Partida, value: string) => {
    setPartidas(
      partidas.map((partida) => {
        if (partida.id !== id) {
          return partida;
        }

        if (field === 'debe' || field === 'haber') {
          const amount = parseFloat(value) || 0;
          return {
            ...partida,
            [field]: amount,
            [field === 'debe' ? 'haber' : 'debe']: amount > 0 ? 0 : partida[field === 'debe' ? 'haber' : 'debe'],
          };
        }

        if (field === 'accountId') {
          const selectedCuenta = cuentasDisponiblesMap.get(value);
          return {
            ...partida,
            accountId: selectedCuenta?.value || '',
            accountCode: selectedCuenta?.value || '',
            accountName: selectedCuenta?.name || '',
          };
        }

        return { ...partida, [field]: value };
      })
    );
  };

  const agregarPartida = () => {
    setPartidas([
      ...partidas,
      {
        id: Date.now(),
        accountId: '',
        accountCode: '',
        accountName: '',
        debe: 0,
        haber: 0,
        detalle: '',
      },
    ]);
  };

  const eliminarPartida = (id: number) => {
    setPartidas(partidas.filter((partida) => partida.id !== id));
  };

  const formatCurrency = (value: number) =>
    `$${value.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const { totalDebe, totalHaber, diferencia } = useMemo(() => {
    const debe = partidas.reduce((sum, partida) => sum + partida.debe, 0);
    const haber = partidas.reduce((sum, partida) => sum + partida.haber, 0);
    return {
      totalDebe: debe,
      totalHaber: haber,
      diferencia: debe - haber,
    };
  }, [partidas]);

  const isBalanced = Math.abs(diferencia) < 0.001 && totalDebe > 0;

  const buildEntryData = (useOnlyCompleteLines: boolean) => {
    const selectedLines = useOnlyCompleteLines
      ? partidas.filter((partida) => partida.accountId)
      : partidas;

    return {
      companyId: userProfile?.activeCompanyId || '',
      date: format(date ?? new Date(), 'yyyy-MM-dd'),
      description: descripcion,
      reference: {
        module: 'manual',
        operationId: referencia || `manual-${Date.now()}`,
      },
      lines: selectedLines.map((partida) => ({
        accountId: partida.accountId,
        accountCode: partida.accountCode,
        accountName: partida.accountName,
        debe: partida.debe,
        haber: partida.haber,
        detalle: partida.detalle,
        centroCostoId: esDeResultados(partida.accountId) ? partida.centroCostoId || '' : '',
      })),
    };
  };

  const handleSave = async () => {
    const partidasCompletas = partidas.filter((partida) => partida.accountId);

    if (!isBalanced || !date || !descripcion || !userProfile?.activeCompanyId) {
      toast({
        variant: 'destructive',
        title: 'Datos incompletos o incorrectos',
        description:
          'Asegúrate de que el asiento esté balanceado y todos los campos obligatorios estén completos.',
      });
      return;
    }

    if (partidasCompletas.length < 2) {
      toast({
        variant: 'destructive',
        title: 'Partidas incompletas',
        description: 'Debes seleccionar al menos dos cuentas contables válidas.',
      });
      return;
    }

    if (partidasCompletas.some((partida) => !cuentasDisponiblesMap.has(partida.accountId))) {
      toast({
        variant: 'destructive',
        title: 'Cuenta no válida',
        description:
          'Una o más cuentas ya no existen en el plan de cuentas o no aceptan movimientos.',
      });
      return;
    }

    setIsLoading(true);

    const entryData = buildEntryData(true);

    try {
      if (currentDraftId) {
        await publishJournalDraft(userProfile.activeCompanyId, currentDraftId);
      } else {
        await postJournalEntry(entryData);
      }
      toast({
        title: 'Asiento contabilizado',
        description: 'La transacción ha sido registrada en el libro diario.',
      });
      router.push('/libro-diario');
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al guardar',
        description: error.message || 'No se pudo guardar el asiento contable.',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!date || !descripcion || !userProfile?.activeCompanyId) {
      toast({
        variant: 'destructive',
        title: 'Datos incompletos',
        description: 'La fecha y la descripción son obligatorias para guardar el borrador.',
      });
      return;
    }

    setIsLoading(true);

    try {
      const result = await saveJournalDraft(buildEntryData(false), currentDraftId ?? undefined);
      const nextDraftId = currentDraftId ?? result.entryId;
      setCurrentDraftId(nextDraftId);
      setSourceMode('draft');
      toast({
        title: 'Borrador guardado',
        description: 'El asiento se guardó como borrador.',
      });
      router.replace(`/libro-diario/nuevo?draft=${nextDraftId}`);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al guardar borrador',
        description: error.message || 'No se pudo guardar el borrador.',
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen w-full flex-col bg-muted/40">
      <div className="flex-1 space-y-6 p-4 sm:p-6 md:p-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-headline text-3xl font-bold">Nuevo Asiento Contable</h1>
            <p className="text-muted-foreground">
              {sourceMode === 'draft'
                ? 'Edita un borrador contable antes de publicarlo'
                : sourceMode === 'template'
                  ? 'Asiento precargado desde una plantilla contable'
                  : sourceMode === 'recurring'
                    ? 'Asiento precargado desde una recurrencia configurada'
                    : 'Registra las transacciones en el libro diario'}
            </p>
          </div>
          <Button variant="ghost" asChild>
            <Link href="/libro-diario">
              <X className="mr-2 h-4 w-4" />
              Cancelar
            </Link>
          </Button>
        </div>

        <Card>
          <CardHeader className="flex flex-row items-center gap-3">
            <Book className="h-6 w-6" />
            <CardTitle className="font-headline text-xl">Información General</CardTitle>
          </CardHeader>
          <CardContent>
            <form className="grid gap-6 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="fecha">Fecha *</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      className={cn(
                        'w-full justify-start text-left font-normal',
                        !date && 'text-muted-foreground'
                      )}
                    >
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {date ? format(date, 'PPP', { locale: es }) : <span>Elige una fecha</span>}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0">
                    <Calendar
                      mode="single"
                      selected={date}
                      onSelect={setDate}
                      initialFocus
                      locale={es}
                    />
                  </PopoverContent>
                </Popover>
              </div>

              <div className="space-y-2">
                <Label htmlFor="numero_asiento">Número de Asiento</Label>
                <Input
                  id="numero_asiento"
                  placeholder="Se genera automáticamente"
                  disabled
                />
              </div>

              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="descripcion">Descripción *</Label>
                <Textarea
                  id="descripcion"
                  placeholder="Descripción del asiento contable"
                  className="min-h-[100px]"
                  value={descripcion}
                  onChange={(e) => setDescripcion(e.target.value)}
                />
              </div>

              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="referencia">Referencia</Label>
                <Input
                  id="referencia"
                  placeholder="Ej: FAC-001, CHQ-123"
                  value={referencia}
                  onChange={(e) => setReferencia(e.target.value)}
                />
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="font-headline text-xl">Partidas Contables</CardTitle>
              <Button variant="link" onClick={agregarPartida} className="pr-0">
                <Plus className="mr-2 h-4 w-4" />
                Agregar partida
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            {partidas.map((partida, index) => (
              <div
                key={partida.id}
                className="relative rounded-lg border bg-background p-4"
              >
                {index > 1 && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="absolute -right-3 -top-3 h-7 w-7 rounded-full bg-muted text-muted-foreground hover:bg-destructive hover:text-destructive-foreground"
                    onClick={() => eliminarPartida(partida.id)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2 md:col-span-2">
                    <Label>Cuenta Contable *</Label>
                    <SearchableSelect
                      items={cuentasDisponibles.map((cuenta) => ({
                        value: cuenta.value,
                        label: cuenta.label,
                        keywords: `${cuenta.name} ${cuenta.nature}`,
                      }))}
                      value={partida.accountId}
                      onValueChange={(currentValue) => {
                        handlePartidaChange(partida.id, 'accountId', currentValue);
                        setOpenComboboxId(null);
                        focusPreferredAmountField(partida.id, currentValue);
                      }}
                      open={openComboboxId === partida.id}
                      onOpenChange={(isOpen) =>
                        setOpenComboboxId(isOpen ? partida.id : null)
                      }
                      disabled={isLoadingAccounts}
                      placeholder={isLoadingAccounts ? 'Cargando cuentas...' : 'Seleccionar cuenta...'}
                      searchPlaceholder="Buscar cuenta..."
                      emptyMessage={isLoadingAccounts ? 'Cargando cuentas...' : 'No se encontró la cuenta.'}
                      onTriggerKeyDown={(event) => {
                        if (event.key === 'Tab' && partida.accountId && !event.shiftKey) {
                          event.preventDefault();
                          focusPreferredAmountField(partida.id, partida.accountId);
                        }
                      }}
                    />
                  </div>

                  <div className="space-y-2">
                    <Label>Debe</Label>
                    <Input
                      type="number"
                      placeholder="0.00"
                      value={partida.debe === 0 ? '' : partida.debe}
                      ref={(element) => {
                        amountInputRefs.current[`${partida.id}-debe`] = element;
                      }}
                      onChange={(e) =>
                        handlePartidaChange(partida.id, 'debe', e.target.value)
                      }
                      onKeyDown={(event) => {
                        if (event.key === 'Tab' && !event.shiftKey && partida.debe > 0) {
                          event.preventDefault();
                          const haberInput = amountInputRefs.current[`${partida.id}-haber`];
                          haberInput?.focus();
                          haberInput?.select();
                        }
                      }}
                    />
                  </div>

                  <div className="space-y-2">
                    <Label>Haber</Label>
                    <Input
                      type="number"
                      placeholder="0.00"
                      value={partida.haber === 0 ? '' : partida.haber}
                      ref={(element) => {
                        amountInputRefs.current[`${partida.id}-haber`] = element;
                      }}
                      onChange={(e) =>
                        handlePartidaChange(partida.id, 'haber', e.target.value)
                      }
                    />
                  </div>

                  {centros.some((c) => c.active) && esDeResultados(partida.accountId) ? (
                    <div className="space-y-2 md:col-span-2">
                      <Label>Centro de costo {centroObligatorio ? '' : '(opcional)'}</Label>
                      <SearchableSelect
                        items={[
                          ...(centroObligatorio ? [] : [{ value: '', label: 'Sin centro' }]),
                          ...centros
                            .filter((c) => c.active || c.id === partida.centroCostoId)
                            .map((c) => ({ value: c.id, label: `${c.code} · ${c.name}`, keywords: `${c.code} ${c.name}` })),
                        ]}
                        value={partida.centroCostoId || ''}
                        onValueChange={(value) => handlePartidaChange(partida.id, 'centroCostoId', value)}
                        placeholder="Elegir centro de costo"
                      />
                    </div>
                  ) : null}

                  <div className="space-y-2 md:col-span-2">
                    <Label>Detalle (opcional)</Label>
                    <Textarea
                      placeholder="Descripción adicional de la partida"
                      value={partida.detalle}
                      onChange={(e) =>
                        handlePartidaChange(partida.id, 'detalle', e.target.value)
                      }
                    />
                  </div>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="font-headline text-xl">Resumen</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Total Debe:</span>
                <span className="font-medium">{formatCurrency(totalDebe)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Total Haber:</span>
                <span className="font-medium">{formatCurrency(totalHaber)}</span>
              </div>
              <Separator className="my-2" />
              <div className="flex justify-between font-semibold">
                <span>Diferencia:</span>
                <span
                  className={cn(
                    diferencia === 0 ? 'text-green-600' : 'text-destructive'
                  )}
                >
                  {formatCurrency(diferencia)}
                </span>
              </div>
            </div>

            {diferencia === 0 ? (
              <Alert className="border-green-300 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-950/50 dark:text-green-300">
                <AlertCircle className="h-4 w-4 text-green-600" />
                <AlertTitle className="font-semibold">Asiento Balanceado</AlertTitle>
                <AlertDescription>
                  El debe y haber están equilibrados.
                </AlertDescription>
              </Alert>
            ) : (
              <Alert variant="destructive">
                <TriangleAlert className="h-4 w-4" />
                <AlertTitle className="font-semibold">Asiento Desbalanceado</AlertTitle>
                <AlertDescription>
                  La suma del debe y el haber no coinciden.
                </AlertDescription>
              </Alert>
            )}

            <div className="space-y-3">
              <Button
                size="lg"
                variant="outline"
                className="w-full"
                disabled={isLoading || isLoadingAccounts || isLoadingSource}
                onClick={handleSaveDraft}
              >
                {isLoading ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Book className="mr-2 h-4 w-4" />
                )}
                {currentDraftId ? 'Actualizar borrador' : 'Guardar borrador'}
              </Button>
              <Button
                size="lg"
                className="w-full bg-[#1e61f0] hover:bg-[#1e61f0]/90 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={!isBalanced || isLoading || isLoadingAccounts || isLoadingSource}
                onClick={handleSave}
              >
                {isLoading ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <FileCheck2 className="mr-2 h-4 w-4" />
                )}
                {currentDraftId ? 'Publicar borrador' : 'Publicar asiento'}
              </Button>
            </div>

            <Alert className="border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300">
              <Info className="h-4 w-4 text-blue-600" />
              <AlertTitle className="font-semibold">
                Principio de Partida Doble
              </AlertTitle>
              <AlertDescription>
                Todo asiento debe tener al menos una cuenta en el debe y una en el
                haber, y ambos totales deben ser iguales.
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
