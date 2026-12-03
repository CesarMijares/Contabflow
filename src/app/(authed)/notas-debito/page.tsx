'use client';

import { hoyEcuador } from '@/lib/fecha-ecuador';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FilePlus2, Loader2, Plus, Search } from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';

type NotaDebito = {
  id: string;
  numero?: string;
  relatedDocument?: string;
  thirdPartyName?: string;
  thirdPartyRuc?: string;
  issueDate?: string;
  reasonCode?: string;
  description?: string;
  base?: number;
  iva?: number;
  total?: number;
  estado?: string;
  sriStatus?: string;
};

const reasonOptions = [
  { value: 'intereses', label: 'Intereses' },
  { value: 'costos_gastos', label: 'Recuperación de costos y gastos' },
  { value: 'diferencia_precio', label: 'Diferencia de precio' },
  { value: 'recargo', label: 'Recargo autorizado' },
];

const formatCurrency = (value: unknown) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value ?? 0));

const normalizeDocumentNumber = (value: string) => value.trim().slice(0, 18);

export default function NotasDebitoPage() {
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const companyId = userProfile?.activeCompanyId;
  const [notas, setNotas] = useState<NotaDebito[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [form, setForm] = useState({
    relatedDocument: '',
    thirdPartyName: '',
    thirdPartyRuc: '',
    issueDate: hoyEcuador(),
    reasonCode: 'intereses',
    description: '',
    base: '',
    ivaRate: '15',
  });

  const totalPreview = useMemo(() => {
    const base = Number(form.base || 0);
    const rate = Number(form.ivaRate || 0);
    const iva = Number.isFinite(base) && Number.isFinite(rate) ? base * (rate / 100) : 0;
    return { base, iva, total: base + iva };
  }, [form.base, form.ivaRate]);

  const loadNotas = useCallback(async () => {
    if (!companyId || !user) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/notas-debito?companyId=${encodeURIComponent(companyId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudieron cargar las notas de débito.');
      setNotas(result.notas ?? []);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudieron cargar las notas de débito.',
      });
    } finally {
      setLoading(false);
    }
  }, [companyId, toast, user]);

  useEffect(() => {
    void loadNotas();
  }, [loadNotas]);

  const filteredNotas = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return notas;
    return notas.filter((nota) =>
      [
        nota.numero,
        nota.relatedDocument,
        nota.thirdPartyName,
        nota.thirdPartyRuc,
        nota.reasonCode,
        nota.estado,
      ]
        .join(' ')
        .toLowerCase()
        .includes(term)
    );
  }, [notas, searchTerm]);

  const saveNota = async () => {
    if (!companyId || !user) return;
    setSaving(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/notas-debito', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ companyId, ...form }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo crear la nota de débito.');

      toast({
        title: 'Nota de débito creada',
        description: 'Quedó registrada como borrador para control tributario.',
      });
      setForm({
        relatedDocument: '',
        thirdPartyName: '',
        thirdPartyRuc: '',
        issueDate: hoyEcuador(),
        reasonCode: 'intereses',
        description: '',
        base: '',
        ivaRate: '15',
      });
      await loadNotas();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo crear',
        description: error.message || 'Revisa los datos de la nota de débito.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="form-ribbon relative flex shrink-0 items-center justify-between border-b px-6 py-4">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div>
            <h1 className="font-headline text-2xl font-semibold text-foreground">Notas de Débito</h1>
            <p className="text-sm text-muted-foreground">
              Registra intereses, recargos y recuperación de costos sin usar este documento para corregir clientes o RUC.
            </p>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto grid max-w-7xl gap-6 xl:grid-cols-[430px_1fr]">
          <Card className="h-fit overflow-hidden border-blue-100">
            <CardHeader className="border-b border-blue-100 bg-blue-50/70">
              <CardTitle>Nueva nota de débito</CardTitle>
              <CardDescription>Solo para aumento de valor por conceptos válidos.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 p-6">
              <Alert className="border-amber-200 bg-amber-50 text-amber-900">
                <FilePlus2 className="h-4 w-4" />
                <AlertTitle>No corrige consumidor final</AlertTitle>
                <AlertDescription>
                  Si el proveedor reemplazó una factura emitida como consumidor final, usa “Corregir documento” en la ficha de compra.
                </AlertDescription>
              </Alert>

              <div className="space-y-2">
                <Label>Documento relacionado</Label>
                <Input
                  value={form.relatedDocument}
                  maxLength={18}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      relatedDocument: normalizeDocumentNumber(event.target.value),
                    }))
                  }
                  placeholder="001-001-000000123"
                />
              </div>
              <div className="space-y-2">
                <Label>Cliente / proveedor</Label>
                <Input
                  value={form.thirdPartyName}
                  onChange={(event) => setForm((current) => ({ ...current, thirdPartyName: event.target.value }))}
                />
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>RUC</Label>
                  <Input
                    value={form.thirdPartyRuc}
                    maxLength={13}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        thirdPartyRuc: event.target.value.replace(/\D/g, '').slice(0, 13),
                      }))
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>Fecha</Label>
                  <Input
                    type="date"
                    value={form.issueDate}
                    onChange={(event) => setForm((current) => ({ ...current, issueDate: event.target.value }))}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Motivo</Label>
                <Select
                  value={form.reasonCode}
                  onValueChange={(value) => setForm((current) => ({ ...current, reasonCode: value }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {reasonOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Descripción</Label>
                <Textarea
                  value={form.description}
                  onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                  placeholder="Detalle del recargo, interés o costo adicional"
                />
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Base</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.base}
                    onChange={(event) => setForm((current) => ({ ...current, base: event.target.value }))}
                  />
                </div>
                <div className="space-y-2">
                  <Label>IVA %</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.ivaRate}
                    onChange={(event) => setForm((current) => ({ ...current, ivaRate: event.target.value }))}
                  />
                </div>
              </div>

              <div className="rounded-md bg-blue-50 p-3 text-sm text-blue-950">
                <div className="flex justify-between"><span>IVA</span><strong>{formatCurrency(totalPreview.iva)}</strong></div>
                <div className="flex justify-between"><span>Total</span><strong>{formatCurrency(totalPreview.total)}</strong></div>
              </div>

              <Button
                className="w-full rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90"
                disabled={saving}
                onClick={() => void saveNota()}
              >
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
                Crear borrador
              </Button>
            </CardContent>
          </Card>

          <Card className="overflow-hidden border-blue-100">
            <CardHeader className="border-b border-blue-100 bg-blue-50/70">
              <CardTitle>Historial</CardTitle>
              <CardDescription>Notas de débito registradas en la empresa activa.</CardDescription>
            </CardHeader>
            <CardContent className="p-6">
              <div className="relative mb-4">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="Buscar por número, tercero o RUC..."
                  className="pl-9"
                />
              </div>
              {loading ? (
                <div className="py-8 text-center text-sm text-muted-foreground">Cargando notas de débito...</div>
              ) : filteredNotas.length === 0 ? (
                <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
                  No hay notas de débito registradas.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Número</TableHead>
                        <TableHead>Documento</TableHead>
                        <TableHead>Tercero</TableHead>
                        <TableHead>Fecha</TableHead>
                        <TableHead>Estado</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredNotas.map((nota) => (
                        <TableRow key={nota.id}>
                          <TableCell className="font-medium">{nota.numero || nota.id}</TableCell>
                          <TableCell>{nota.relatedDocument || '-'}</TableCell>
                          <TableCell>{nota.thirdPartyName || '-'}</TableCell>
                          <TableCell>{nota.issueDate || '-'}</TableCell>
                          <TableCell>
                            <Badge variant="outline">{nota.estado || 'Borrador'}</Badge>
                          </TableCell>
                          <TableCell className="text-right">{formatCurrency(nota.total)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
