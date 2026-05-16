'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { BookCopy, FileCheck2, X } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useToast } from '@/hooks/use-toast';

type FirestoreAccount = {
  id: string;
  code: string;
  name: string;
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

export default function NuevaCuentaPage() {
  const SIN_CUENTA_PADRE = '__sin_cuenta_padre__';
  const router = useRouter();
  const { userProfile, user } = useAuth();
  const { toast } = useToast();

  const [loading, setLoading] = useState(false);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [accounts, setAccounts] = useState<FirestoreAccount[]>([]);
  const [codigo, setCodigo] = useState('');
  const [nombre, setNombre] = useState('');
  const [tipoCuenta, setTipoCuenta] = useState('');
  const [naturalezaCuenta, setNaturalezaCuenta] = useState('');
  const [grupoEstadoFinanciero, setGrupoEstadoFinanciero] = useState('');
  const [cuentaPadre, setCuentaPadre] = useState(SIN_CUENTA_PADRE);
  const [nivelCuenta, setNivelCuenta] = useState('detalle');
  const [descripcion, setDescripcion] = useState('');

  const loadAccounts = useCallback(async () => {
    if (!userProfile?.activeCompanyId || !user) {
      setAccounts([]);
      setLoadingAccounts(false);
      return;
    }

    setLoadingAccounts(true);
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
        title: 'Error al cargar cuentas',
        description: error.message || 'No se pudo cargar el plan de cuentas.',
      });
    } finally {
      setLoadingAccounts(false);
    }
  }, [toast, user, userProfile?.activeCompanyId]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const parentOptions = useMemo(
    () => accounts.filter((account) => account.code !== codigo.trim()),
    [accounts, codigo]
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

  const handleGuardar = async () => {
    if (!codigo.trim() || !nombre.trim() || !tipoCuenta || !naturalezaCuenta || !grupoEstadoFinanciero) {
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

    setLoading(true);

    try {
      const token = await user.getIdToken();

      const response = await fetch('/api/plan-cuentas', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          codigo: codigo.trim(),
          nombre: nombre.trim(),
          tipoCuenta,
          naturalezaCuenta,
          grupoEstadoFinanciero,
          cuentaPadre: cuentaPadre === SIN_CUENTA_PADRE ? null : cuentaPadre,
          nivelCuenta,
          descripcion: descripcion.trim() || null,
          companyId: userProfile.activeCompanyId,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Error al guardar');
      }

      toast({
        title: 'Éxito',
        description: `Cuenta ${codigo.trim()} creada correctamente.`,
      });

      setTimeout(() => {
        router.push('/plan-de-cuentas');
      }, 1000);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo guardar la cuenta.',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen w-full flex-col bg-muted/40">
      <div className="flex-1 space-y-6 p-4 sm:p-6 md:p-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-headline text-3xl font-bold">Crear Nueva Cuenta</h1>
            <p className="text-muted-foreground">Añade una nueva cuenta a tu plan contable.</p>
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
                <Label htmlFor="codigo">Código de la Cuenta *</Label>
                <Input
                  id="codigo"
                  placeholder="Ej: 1.1.01.001"
                  value={codigo}
                  onChange={(e) => setCodigo(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="nombre">Nombre de la Cuenta *</Label>
                <Input
                  id="nombre"
                  placeholder="Nombre de la cuenta"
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
                  Define dónde aparecerá esta cuenta en el balance general o estado de resultados.
                </p>
              </div>

              <div className="space-y-2">
                <Label>Cuenta Padre (Opcional)</Label>
                <Select value={cuentaPadre} onValueChange={setCuentaPadre} disabled={loadingAccounts}>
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
                <RadioGroup value={nivelCuenta} onValueChange={setNivelCuenta} className="flex gap-4">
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
                  Las cuentas de grupo contienen otras cuentas, mientras que las de detalle reciben movimientos.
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
                disabled={loading}
              >
                <FileCheck2 className="mr-2 h-4 w-4" />
                {loading ? 'Guardando...' : 'Guardar Cuenta'}
              </Button>
            </div>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}

