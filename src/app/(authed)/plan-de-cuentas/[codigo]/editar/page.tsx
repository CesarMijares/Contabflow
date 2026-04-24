'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { BookCopy, FileCheck2, Loader2, X } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';

type ApiAccount = {
  id: string;
  code: string;
  name: string;
  type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  nature?: 'DEBIT' | 'CREDIT' | null;
  financialGroup?:
    | 'CURRENT_ASSET'
    | 'NON_CURRENT_ASSET'
    | 'CURRENT_LIABILITY'
    | 'NON_CURRENT_LIABILITY'
    | 'EQUITY'
    | 'INCOME'
    | 'EXPENSE'
    | null;
  parentId: string | null;
  isActive: boolean;
  acceptsEntries?: boolean;
  description?: string | null;
};

const SIN_CUENTA_PADRE = '__sin_cuenta_padre__';

const typeToFormValue: Record<ApiAccount['type'], string> = {
  ASSET: 'activo',
  LIABILITY: 'pasivo',
  EQUITY: 'patrimonio',
  INCOME: 'ingreso',
  EXPENSE: 'gasto',
};

const natureToFormValue = (nature?: ApiAccount['nature'], type?: ApiAccount['type']) => {
  if (nature === 'CREDIT') return 'acreedora';
  if (nature === 'DEBIT') return 'deudora';
  if (type === 'LIABILITY' || type === 'EQUITY' || type === 'INCOME') return 'acreedora';
  return 'deudora';
};

const financialGroupOptions = {
  activo: [
    { value: 'CURRENT_ASSET', label: 'Activo corriente' },
    { value: 'NON_CURRENT_ASSET', label: 'Activo no corriente' },
  ],
  pasivo: [
    { value: 'CURRENT_LIABILITY', label: 'Pasivo corriente' },
    { value: 'NON_CURRENT_LIABILITY', label: 'Pasivo no corriente' },
  ],
  patrimonio: [{ value: 'EQUITY', label: 'Patrimonio' }],
  ingreso: [{ value: 'INCOME', label: 'Ingreso' }],
  gasto: [{ value: 'EXPENSE', label: 'Gasto' }],
} as const;

export default function EditarCuentaPage() {
  const params = useParams<{ codigo: string }>();
  const codigo = typeof params?.codigo === 'string' ? params.codigo : '';
  const router = useRouter();
  const { user, userProfile } = useAuth();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [codigoCuenta, setCodigoCuenta] = useState('');
  const [nombre, setNombre] = useState('');
  const [tipoCuenta, setTipoCuenta] = useState('');
  const [naturalezaCuenta, setNaturalezaCuenta] = useState('');
  const [grupoEstadoFinanciero, setGrupoEstadoFinanciero] = useState('');
  const [cuentaPadre, setCuentaPadre] = useState(SIN_CUENTA_PADRE);
  const [nivelCuenta, setNivelCuenta] = useState<'grupo' | 'detalle'>('detalle');
  const [descripcion, setDescripcion] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [accounts, setAccounts] = useState<ApiAccount[]>([]);

  const parentOptions = useMemo(
    () => accounts.filter((account) => account.code !== codigoCuenta),
    [accounts, codigoCuenta]
  );

  const financialOptions = useMemo(
    () =>
      (financialGroupOptions[tipoCuenta as keyof typeof financialGroupOptions] ?? []) as readonly {
        value: string;
        label: string;
      }[],
    [tipoCuenta]
  );

  useEffect(() => {
    if (!financialOptions.length) {
      setGrupoEstadoFinanciero('');
      return;
    }

    setGrupoEstadoFinanciero((current) =>
      financialOptions.some((option) => option.value === current)
        ? current
        : financialOptions[0]?.value ?? ''
    );
  }, [financialOptions]);

  const loadAccount = useCallback(async () => {
    if (!user || !userProfile?.activeCompanyId || !codigo) {
      setLoading(false);
      return;
    }

    setLoading(true);

    try {
      const token = await user.getIdToken();
      const [accountResponse, accountsResponse] = await Promise.all([
        fetch(
          `/api/plan-cuentas/${encodeURIComponent(codigo)}?companyId=${encodeURIComponent(
            userProfile.activeCompanyId
          )}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        ),
        fetch(`/api/plan-cuentas?companyId=${encodeURIComponent(userProfile.activeCompanyId)}`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }),
      ]);

      const accountData = await accountResponse.json();
      const accountsData = await accountsResponse.json();

      if (!accountResponse.ok) {
        throw new Error(accountData.error || 'No se pudo cargar la cuenta.');
      }

      if (!accountsResponse.ok) {
        throw new Error(accountsData.error || 'No se pudieron cargar las cuentas.');
      }

      const cuenta: ApiAccount = accountData.cuenta;
      setCodigoCuenta(cuenta.code);
      setNombre(cuenta.name);
      setTipoCuenta(typeToFormValue[cuenta.type]);
      setNaturalezaCuenta(natureToFormValue(cuenta.nature, cuenta.type));
      setGrupoEstadoFinanciero(cuenta.financialGroup || '');
      setCuentaPadre(cuenta.parentId || SIN_CUENTA_PADRE);
      setNivelCuenta(cuenta.acceptsEntries === false ? 'grupo' : 'detalle');
      setDescripcion(cuenta.description || '');
      setIsActive(Boolean(cuenta.isActive));
      setAccounts(accountsData.cuentas || []);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo cargar la cuenta.',
      });
      router.push('/plan-de-cuentas');
    } finally {
      setLoading(false);
    }
  }, [codigo, router, toast, user, userProfile?.activeCompanyId]);

  useEffect(() => {
    void loadAccount();
  }, [loadAccount]);

  const handleGuardar = async () => {
    if (!codigoCuenta.trim() || !nombre.trim() || !tipoCuenta || !naturalezaCuenta || !grupoEstadoFinanciero) {
      toast({
        variant: 'destructive',
        title: 'Campos requeridos',
        description: 'Completa el código, nombre, tipo y naturaleza de la cuenta.',
      });
      return;
    }

    if (!userProfile?.activeCompanyId || !user) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No hay una empresa activa.',
      });
      return;
    }

    setSaving(true);

    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/plan-cuentas/${encodeURIComponent(codigoCuenta)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          nombre: nombre.trim(),
          tipoCuenta,
          naturalezaCuenta,
          grupoEstadoFinanciero,
          cuentaPadre: cuentaPadre === SIN_CUENTA_PADRE ? null : cuentaPadre,
          descripcion: descripcion.trim() || null,
          companyId: userProfile.activeCompanyId,
          isActive,
          aceptaMovimientos: nivelCuenta === 'detalle',
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Error al guardar');
      }

      toast({
        title: 'Éxito',
        description: `Cuenta ${codigoCuenta} actualizada correctamente.`,
      });

      setTimeout(() => {
        router.push('/plan-de-cuentas');
      }, 700);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo actualizar la cuenta.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted/40">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Cargando cuenta...
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen w-full flex-col bg-muted/40">
      <div className="flex-1 space-y-6 p-4 sm:p-6 md:p-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-headline text-3xl font-bold">Editar Cuenta</h1>
            <p className="text-muted-foreground">
              Modifica manualmente los datos de la cuenta contable.
            </p>
          </div>
          <Button variant="ghost" asChild>
            <Link href="/plan-de-cuentas">
              <X className="mr-2 h-4 w-4" />
              Cancelar
            </Link>
          </Button>
        </div>

        <Card>
          <CardHeader className="flex flex-row items-center gap-3">
            <BookCopy className="h-6 w-6" />
            <CardTitle className="font-headline text-xl">Detalles de la Cuenta</CardTitle>
          </CardHeader>
          <CardContent>
            <form className="grid gap-6 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="codigo">Código de la Cuenta</Label>
                <Input id="codigo" value={codigoCuenta} onChange={(e) => setCodigoCuenta(e.target.value)} disabled />
                <p className="text-xs text-muted-foreground">
                  El código se mantiene bloqueado para no romper relaciones contables.
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="nombre">Nombre de la Cuenta *</Label>
                <Input
                  id="nombre"
                  placeholder="Ej: Caja General"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label>Tipo de Cuenta *</Label>
                <Select value={tipoCuenta} onValueChange={setTipoCuenta}>
                  <SelectTrigger>
                    <SelectValue placeholder="Seleccione un tipo" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="activo">Activo</SelectItem>
                    <SelectItem value="pasivo">Pasivo</SelectItem>
                    <SelectItem value="patrimonio">Patrimonio</SelectItem>
                    <SelectItem value="ingreso">Ingreso</SelectItem>
                    <SelectItem value="gasto">Gasto</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Naturaleza de la Cuenta *</Label>
                <Select value={naturalezaCuenta} onValueChange={setNaturalezaCuenta}>
                  <SelectTrigger>
                    <SelectValue placeholder="Seleccione la naturaleza" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="deudora">Deudora</SelectItem>
                    <SelectItem value="acreedora">Acreedora</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Clasificación financiera *</Label>
                <Select
                  value={grupoEstadoFinanciero}
                  onValueChange={setGrupoEstadoFinanciero}
                  disabled={financialOptions.length === 0}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Seleccione el grupo financiero" />
                  </SelectTrigger>
                  <SelectContent>
                    {financialOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Define dónde aparecerá esta cuenta en balance general o estado de resultados.
                </p>
              </div>

              <div className="space-y-2">
                <Label>Cuenta Padre (Opcional)</Label>
                <Select value={cuentaPadre} onValueChange={setCuentaPadre}>
                  <SelectTrigger>
                    <SelectValue placeholder="Seleccione una cuenta padre" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={SIN_CUENTA_PADRE}>Sin cuenta padre</SelectItem>
                    {parentOptions.map((account) => (
                      <SelectItem key={account.code} value={account.code}>
                        {account.code} - {account.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2 md:col-span-2">
                <Label>Nivel de la Cuenta *</Label>
                <RadioGroup
                  value={nivelCuenta}
                  onValueChange={(value) => setNivelCuenta(value as 'grupo' | 'detalle')}
                  className="flex gap-4"
                >
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="grupo" id="grupo" />
                    <Label htmlFor="grupo" className="font-normal">
                      Cuenta de Grupo
                    </Label>
                  </div>
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="detalle" id="detalle" />
                    <Label htmlFor="detalle" className="font-normal">
                      Cuenta de Detalle
                    </Label>
                  </div>
                </RadioGroup>
                <p className="mt-2 text-xs text-muted-foreground">
                  Las cuentas de grupo contienen otras cuentas; las de detalle aceptan movimientos.
                </p>
              </div>

              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="descripcion">Descripción (Opcional)</Label>
                <Textarea
                  id="descripcion"
                  placeholder="Describe el propósito de esta cuenta"
                  className="min-h-[100px]"
                  value={descripcion}
                  onChange={(e) => setDescripcion(e.target.value)}
                />
              </div>

              <div className="space-y-2 md:col-span-2">
                <div className="flex items-center gap-3 rounded-md border p-4">
                  <Checkbox
                    id="cuenta-activa"
                    checked={isActive}
                    onCheckedChange={(checked) => setIsActive(Boolean(checked))}
                  />
                  <div className="space-y-1">
                    <Label htmlFor="cuenta-activa">Cuenta activa</Label>
                    <p className="text-sm text-muted-foreground">
                      Si la desactivas, la cuenta seguirá existiendo pero no se mostrará como operativa.
                    </p>
                  </div>
                </div>
              </div>
            </form>
          </CardContent>

          <CardFooter className="border-t px-6 py-4">
            <div className="flex w-full justify-end gap-3">
              <Button variant="ghost" asChild>
                <Link href="/plan-de-cuentas">Cancelar</Link>
              </Button>
              <Button
                className="bg-[#1e61f0] hover:bg-[#1e61f0]/90"
                onClick={handleGuardar}
                disabled={saving}
              >
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileCheck2 className="mr-2 h-4 w-4" />}
                {saving ? 'Guardando...' : 'Guardar Cambios'}
              </Button>
            </div>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
