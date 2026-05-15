'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Search, Pencil, Plus, Trash2, Loader2, History, ReceiptText, RotateCcw } from 'lucide-react';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { db } from '@/lib/firebase';
import {
  collection,
  getDocs,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  endOfDay,
  endOfMonth,
  endOfYear,
  format,
  isWithinInterval,
  startOfDay,
  startOfMonth,
  startOfYear,
} from 'date-fns';
import type { DateRange } from 'react-day-picker';

type AuditAction =
  | 'CREAR'
  | 'EDITAR'
  | 'ELIMINAR'
  | 'LEER'
  | 'EMITIR'
  | 'CONFIGURAR'
  | 'PAGAR'
  | 'COBRAR'
  | 'REVERSAR';

type AuditRecord = {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  userAvatar?: string;
  action: AuditAction;
  module: string;
  description: string;
  createdAt: string;
  updatedAt?: string;
};

const ACTION_OPTIONS: AuditAction[] = [
  'CREAR',
  'EDITAR',
  'ELIMINAR',
  'LEER',
  'EMITIR',
  'CONFIGURAR',
  'PAGAR',
  'COBRAR',
  'REVERSAR',
];

type PeriodFilter = 'ALL' | 'TODAY' | 'THIS_MONTH' | 'THIS_YEAR' | 'CUSTOM';

const getActionBadgeColor = (action: AuditAction) => {
  switch (action) {
    case 'CREAR':
      return 'bg-green-100 text-green-800 hover:bg-green-100';
    case 'EDITAR':
      return 'bg-yellow-100 text-yellow-800 hover:bg-yellow-100';
    case 'ELIMINAR':
      return 'bg-red-100 text-red-800 hover:bg-red-100';
    case 'LEER':
      return 'bg-blue-100 text-blue-800 hover:bg-blue-100';
    case 'EMITIR':
      return 'bg-purple-100 text-purple-800 hover:bg-purple-100';
    case 'CONFIGURAR':
      return 'bg-slate-100 text-slate-800 hover:bg-slate-100';
    case 'PAGAR':
      return 'bg-orange-100 text-orange-800 hover:bg-orange-100';
    case 'COBRAR':
      return 'bg-emerald-100 text-emerald-800 hover:bg-emerald-100';
    case 'REVERSAR':
      return 'bg-rose-100 text-rose-800 hover:bg-rose-100';
    default:
      return 'bg-gray-100 text-gray-800 hover:bg-gray-100';
  }
};

const formatDateTime = (value: string) =>
  new Intl.DateTimeFormat('es-EC', {
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(new Date(value));

const emptyForm = {
  action: 'CREAR' as AuditAction,
  module: '',
  description: '',
};

export default function AuditoriaPage() {
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const companyId = userProfile?.activeCompanyId;

  const [auditLog, setAuditLog] = useState<AuditRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('ALL');
  const [customRange, setCustomRange] = useState<DateRange | undefined>();
  const [isPeriodPopoverOpen, setIsPeriodPopoverOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<AuditRecord | null>(null);
  const [form, setForm] = useState(emptyForm);

  const loadAuditLog = useCallback(async () => {
    if (!companyId) {
      setAuditLog([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const snapshot = await getDocs(
        query(collection(db, 'companies', companyId, 'auditoria'), orderBy('createdAt', 'desc'))
      );

      const records = snapshot.docs.map((item) => {
        const data = item.data();
        const createdAt = data.createdAt?.toDate?.()?.toISOString?.() ?? new Date().toISOString();
        const updatedAt = data.updatedAt?.toDate?.()?.toISOString?.() ?? undefined;

        return {
          id: item.id,
          userId: data.userId ?? '',
          userName: data.userName ?? 'Usuario',
          userEmail: data.userEmail ?? '',
          userAvatar: data.userAvatar ?? '',
          action: data.action ?? 'LEER',
          module: data.module ?? '',
          description: data.description ?? '',
          createdAt,
          updatedAt,
        } as AuditRecord;
      });

      setAuditLog(records);
    } catch (error) {
      console.error('Error cargando auditoría:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No se pudo cargar la bitácora de auditoría.',
      });
    } finally {
      setLoading(false);
    }
  }, [companyId, toast]);

  useEffect(() => {
    loadAuditLog();
  }, [loadAuditLog]);

  const filteredLog = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const now = new Date();

    return auditLog.filter((record) => {
      const matchesSearch =
        !term ||
        [record.userName, record.userEmail, record.action, record.module, record.description]
          .join(' ')
          .toLowerCase()
          .includes(term);

      const recordDate = new Date(record.updatedAt ?? record.createdAt);
      const matchesPeriod = (() => {
        switch (periodFilter) {
          case 'TODAY':
            return isWithinInterval(recordDate, {
              start: startOfDay(now),
              end: endOfDay(now),
            });
          case 'THIS_MONTH':
            return isWithinInterval(recordDate, {
              start: startOfMonth(now),
              end: endOfMonth(now),
            });
          case 'THIS_YEAR':
            return isWithinInterval(recordDate, {
              start: startOfYear(now),
              end: endOfYear(now),
            });
          case 'CUSTOM':
            if (!customRange?.from) return true;
            return isWithinInterval(recordDate, {
              start: startOfDay(customRange.from),
              end: endOfDay(customRange.to ?? customRange.from),
            });
          case 'ALL':
          default:
            return true;
        }
      })();

      return matchesSearch && matchesPeriod;
    });
  }, [auditLog, searchTerm, periodFilter, customRange]);

  const accountingAuditLog = useMemo(
    () =>
      filteredLog.filter((record) =>
        ['Cuentas por Pagar', 'Cuentas por Cobrar', 'Compras', 'Facturacion', 'Facturación'].includes(record.module)
      ),
    [filteredLog]
  );

  const accountingSummary = useMemo(() => {
    const payments = accountingAuditLog.filter((record) => record.action === 'PAGAR').length;
    const collections = accountingAuditLog.filter((record) => record.action === 'COBRAR').length;
    const reversals = accountingAuditLog.filter((record) => record.action === 'REVERSAR').length;
    const lastEvent = accountingAuditLog[0];

    return {
      total: accountingAuditLog.length,
      payments,
      collections,
      reversals,
      lastEventLabel: lastEvent
        ? `${lastEvent.action} | ${formatDateTime(lastEvent.updatedAt ?? lastEvent.createdAt)}`
        : 'Sin eventos contables',
    };
  }, [accountingAuditLog]);

  const periodLabel = useMemo(() => {
    switch (periodFilter) {
      case 'TODAY':
        return 'Hoy';
      case 'THIS_MONTH':
        return 'Este mes';
      case 'THIS_YEAR':
        return 'Este año';
      case 'CUSTOM':
        if (customRange?.from && customRange?.to) {
          return `${format(customRange.from, 'dd/MM/yyyy')} - ${format(customRange.to, 'dd/MM/yyyy')}`;
        }
        if (customRange?.from) {
          return format(customRange.from, 'dd/MM/yyyy');
        }
        return 'Rango personalizado';
      case 'ALL':
      default:
        return 'Todos los períodos';
    }
  }, [periodFilter, customRange]);

  const resetForm = () => {
    setEditingRecord(null);
    setForm(emptyForm);
  };

  const openCreateDialog = () => {
    resetForm();
    setDialogOpen(true);
  };

  const openEditDialog = (record: AuditRecord) => {
    setEditingRecord(record);
    setForm({
      action: record.action,
      module: record.module,
      description: record.description,
    });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!companyId || !user) {
      return;
    }

    if (!form.module.trim() || !form.description.trim()) {
      toast({
        variant: 'destructive',
        title: 'Campos requeridos',
        description: 'Modulo y descripcion son obligatorios.',
      });
      return;
    }

    setSaving(true);
    try {
      const token = await user.getIdToken();
      if (editingRecord) {
        const response = await fetch(`/api/auditoria/${editingRecord.id}`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            companyId,
            action: form.action,
            module: form.module.trim(),
            description: form.description.trim(),
          }),
        });
        const result = await response.json().catch(() => null);
        if (!response.ok) throw new Error(result?.error || 'No se pudo actualizar auditoria.');

        toast({
          title: 'Registro actualizado',
          description: 'La entrada de auditoria se actualizo correctamente.',
        });
      } else {
        const response = await fetch('/api/auditoria/create', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            companyId,
            action: form.action,
            module: form.module.trim(),
            description: form.description.trim(),
          }),
        });
        const result = await response.json().catch(() => null);
        if (!response.ok) throw new Error(result?.error || 'No se pudo crear auditoria.');

        toast({
          title: 'Registro creado',
          description: 'La entrada de auditoria se guardo correctamente.',
        });
      }

      setDialogOpen(false);
      resetForm();
      await loadAuditLog();
    } catch (error: any) {
      console.error('Error guardando auditoria:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo guardar la entrada de auditoria.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (recordId: string) => {
    if (!companyId || !user) {
      return;
    }

    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/auditoria/${recordId}?companyId=${encodeURIComponent(companyId)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo eliminar auditoria.');

      toast({
        title: 'Registro eliminado',
        description: 'La entrada de auditoria fue eliminada.',
      });
      await loadAuditLog();
    } catch (error: any) {
      console.error('Error eliminando auditoria:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo eliminar la entrada de auditoria.',
      });
    }
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Auditoría del Sistema
            </h1>
            <p className="text-sm text-muted-foreground">
              Bitácora real de actividad almacenada en Firestore.
            </p>
          </div>
        </div>

        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button className="rounded-[3px]" onClick={openCreateDialog}>
              <Plus className="mr-2 h-4 w-4" />
              Nuevo Registro
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[560px]">
            <DialogHeader>
              <DialogTitle>
                {editingRecord ? 'Editar registro de auditoría' : 'Nuevo registro de auditoría'}
              </DialogTitle>
              <DialogDescription>
                Guarda actividad real o notas operativas de control sobre la empresa activa.
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="audit-action">Acción</Label>
                <Select
                  value={form.action}
                  onValueChange={(value) =>
                    setForm((current) => ({ ...current, action: value as AuditAction }))
                  }
                >
                  <SelectTrigger id="audit-action">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ACTION_OPTIONS.map((action) => (
                      <SelectItem key={action} value={action}>
                        {action}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="audit-module">Módulo</Label>
                <Input
                  id="audit-module"
                  placeholder="Ej: Facturación, Tesorería, Configuración Fiscal"
                  value={form.module}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, module: event.target.value }))
                  }
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="audit-description">Descripción</Label>
                <Textarea
                  id="audit-description"
                  rows={4}
                  placeholder="Describe con precisión lo que ocurrió."
                  value={form.description}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, description: event.target.value }))
                  }
                />
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setDialogOpen(false)}>
                Cancelar
              </Button>
              <Button onClick={handleSave} disabled={saving}>
                {saving ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Guardando...
                  </>
                ) : editingRecord ? (
                  'Actualizar'
                ) : (
                  'Guardar'
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-7xl space-y-6">
          <div className="grid gap-4 md:grid-cols-4">
            <Card>
              <CardContent className="flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-sm text-muted-foreground">Eventos contables</p>
                  <p className="text-2xl font-bold">{accountingSummary.total}</p>
                </div>
                <ReceiptText className="h-5 w-5 text-blue-600" />
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-sm text-muted-foreground">Pagos / cobros</p>
                <p className="text-2xl font-bold">
                  {accountingSummary.payments} / {accountingSummary.collections}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-sm text-muted-foreground">Reversos</p>
                  <p className="text-2xl font-bold">{accountingSummary.reversals}</p>
                </div>
                <RotateCcw className="h-5 w-5 text-rose-600" />
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-sm text-muted-foreground">Último evento</p>
                <p className="mt-1 text-sm font-semibold">{accountingSummary.lastEventLabel}</p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Registro de Actividad</CardTitle>
              <CardDescription>
                Historial editable de eventos y observaciones operativas de la empresa.
              </CardDescription>
              <div className="mt-4 flex flex-col gap-4 md:flex-row">
                <div className="relative w-full flex-1">
                  <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder="Buscar por usuario, acción, módulo o descripción..."
                    className="w-full pl-10"
                    value={searchTerm}
                    onChange={(event) => setSearchTerm(event.target.value)}
                  />
                </div>
                <div className="w-full md:max-w-xs">
                  <Popover open={isPeriodPopoverOpen} onOpenChange={setIsPeriodPopoverOpen}>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="w-full justify-between">
                        {periodLabel}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-[340px] space-y-3 p-3">
                      <div className="grid grid-cols-2 gap-2">
                        <Button variant={periodFilter === 'ALL' ? 'default' : 'outline'} onClick={() => { setPeriodFilter('ALL'); setIsPeriodPopoverOpen(false); }}>Todos</Button>
                        <Button variant={periodFilter === 'TODAY' ? 'default' : 'outline'} onClick={() => { setPeriodFilter('TODAY'); setIsPeriodPopoverOpen(false); }}>Hoy</Button>
                        <Button variant={periodFilter === 'THIS_MONTH' ? 'default' : 'outline'} onClick={() => { setPeriodFilter('THIS_MONTH'); setIsPeriodPopoverOpen(false); }}>Este mes</Button>
                        <Button variant={periodFilter === 'THIS_YEAR' ? 'default' : 'outline'} onClick={() => { setPeriodFilter('THIS_YEAR'); setIsPeriodPopoverOpen(false); }}>Este año</Button>
                      </div>
                      <div className="rounded-[5px] border p-3">
                        <div className="mb-3 flex items-center justify-between">
                          <div>
                            <p className="text-sm font-medium">Rango personalizado</p>
                            <p className="text-xs text-muted-foreground">Selecciona fecha inicial y final.</p>
                          </div>
                          {customRange?.from && (
                            <Button variant="ghost" size="sm" onClick={() => { setCustomRange(undefined); setPeriodFilter('ALL'); }}>
                              Limpiar
                            </Button>
                          )}
                        </div>
                        <Calendar
                          mode="range"
                          selected={customRange}
                          onSelect={(range) => {
                            setCustomRange(range);
                            setPeriodFilter('CUSTOM');
                          }}
                          numberOfMonths={1}
                          className="border-0 p-0 shadow-none"
                        />
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="flex items-center justify-center gap-3 py-12 text-muted-foreground">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  Cargando auditoría...
                </div>
              ) : filteredLog.length > 0 ? (
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Usuario</TableHead>
                        <TableHead>Acción</TableHead>
                        <TableHead>Módulo</TableHead>
                        <TableHead>Descripción</TableHead>
                        <TableHead>Fecha y Hora</TableHead>
                        <TableHead className="w-[120px] text-right">Acciones</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredLog.map((log) => (
                        <TableRow key={log.id}>
                          <TableCell>
                            <div className="flex items-center gap-3">
                              <Avatar className="h-9 w-9">
                                <AvatarImage src={log.userAvatar} alt={log.userName} />
                                <AvatarFallback>{log.userName.charAt(0)}</AvatarFallback>
                              </Avatar>
                              <div>
                                <p className="font-medium">{log.userName}</p>
                                <p className="text-xs text-muted-foreground">{log.userEmail}</p>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge className={getActionBadgeColor(log.action)}>{log.action}</Badge>
                          </TableCell>
                          <TableCell className="font-medium">{log.module}</TableCell>
                          <TableCell className="text-muted-foreground">{log.description}</TableCell>
                          <TableCell className="font-mono text-xs">
                            {formatDateTime(log.updatedAt ?? log.createdAt)}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1">
                              <Button variant="ghost" size="icon" onClick={() => openEditDialog(log)}>
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="text-destructive"
                                onClick={() => handleDelete(log.id)}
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
                <div className="flex flex-col items-center justify-center gap-4 rounded-md border py-12 text-center">
                  <History className="h-10 w-10 text-muted-foreground" />
                  <div>
                    {auditLog.length > 0 ? (
                      <>
                        <p className="font-medium text-foreground">No hay resultados para los filtros aplicados</p>
                        <p className="text-sm text-muted-foreground">
                          Ajusta la búsqueda o el período para encontrar registros de auditoría.
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="font-medium text-foreground">No hay registros de auditoría</p>
                        <p className="text-sm text-muted-foreground">
                          Crea el primer registro o empieza a poblarla desde los módulos operativos.
                        </p>
                      </>
                    )}
                  </div>
                  {auditLog.length > 0 ? (
                    <Button
                      variant="outline"
                      onClick={() => {
                        setSearchTerm('');
                        setPeriodFilter('ALL');
                        setCustomRange(undefined);
                      }}
                    >
                      Limpiar filtros
                    </Button>
                  ) : (
                    <Button onClick={openCreateDialog}>
                      <Plus className="mr-2 h-4 w-4" />
                      Nuevo Registro
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
