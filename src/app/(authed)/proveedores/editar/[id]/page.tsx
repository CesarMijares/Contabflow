'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { User, Save, X } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';

type Proveedor = {
  id: string;
  nombre: string;
  ruc: string;
  email: string;
  telefono?: string;
  estado: 'Activo' | 'Inactivo';
  tipoId: 'ruc' | 'cedula' | 'pasaporte';
  direccion?: string;
};

type CompraProveedor = {
  id: string;
  fecha?: string;
  numeroDocumento?: string | null;
  total?: number;
  pagosTotal?: number;
  saldoPendiente?: number;
  estado?: string;
  journalEntryId?: string | null;
  items?: Array<{
    nombre?: string;
    precioCompra?: number;
    cantidad?: number;
  }>;
};

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatCurrency = (value: unknown) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(numberValue(value));

const compraBalance = (compra: CompraProveedor) => {
  if (compra.saldoPendiente != null) return Math.max(numberValue(compra.saldoPendiente), 0);
  return Math.max(numberValue(compra.total) - numberValue(compra.pagosTotal), 0);
};

export default function EditarProveedorPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const providerId = typeof params?.id === 'string' ? params.id : '';
  const { userProfile, user } = useAuth();
  const { toast } = useToast();

  const [provider, setProvider] = useState<Proveedor | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [nombre, setNombre] = useState('');
  const [tipoId, setTipoId] = useState<'ruc' | 'cedula' | 'pasaporte'>('ruc');
  const [ruc, setRuc] = useState('');
  const [email, setEmail] = useState('');
  const [telefono, setTelefono] = useState('');
  const [direccion, setDireccion] = useState('');
  const [estado, setEstado] = useState<'Activo' | 'Inactivo'>('Activo');
  const [isSaving, setIsSaving] = useState(false);
  const [compras, setCompras] = useState<CompraProveedor[]>([]);
  const [purchaseTotals, setPurchaseTotals] = useState({
    count: 0,
    totalComprado: 0,
    totalPagado: 0,
    saldoPendiente: 0,
  });
  const [loadingCompras, setLoadingCompras] = useState(false);

  const loadProvider = useCallback(async () => {
    if (!user || !userProfile?.activeCompanyId || !providerId) {
      setProvider(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/proveedores/${providerId}?companyId=${encodeURIComponent(userProfile.activeCompanyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo cargar el proveedor.');
      }
      setProvider(result.proveedor ?? null);
    } catch (error: any) {
      setProvider(null);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo cargar el proveedor.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [providerId, toast, user, userProfile?.activeCompanyId]);

  useEffect(() => {
    void loadProvider();
  }, [loadProvider]);

  useEffect(() => {
    if (!provider) return;
    setNombre(provider.nombre ?? '');
    setTipoId(provider.tipoId ?? 'ruc');
    setRuc(provider.ruc ?? '');
    setEmail(provider.email ?? '');
    setTelefono(provider.telefono ?? '');
    setDireccion(provider.direccion ?? '');
    setEstado(provider.estado ?? 'Activo');
  }, [provider]);

  useEffect(() => {
    async function loadComprasProveedor() {
      if (!user || !userProfile?.activeCompanyId || !providerId) return;

      setLoadingCompras(true);
      try {
        const token = await user.getIdToken();
        const response = await fetch(
          `/api/proveedores/${providerId}/purchases?companyId=${encodeURIComponent(userProfile.activeCompanyId)}`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        const result = await response.json();
        if (!response.ok) {
          throw new Error(result.error || 'No se pudieron cargar compras del proveedor.');
        }
        setCompras(result.compras ?? []);
        setPurchaseTotals(
          result.totals ?? { count: 0, totalComprado: 0, totalPagado: 0, saldoPendiente: 0 }
        );
      } finally {
        setLoadingCompras(false);
      }
    }

    void loadComprasProveedor();
  }, [providerId, user, userProfile?.activeCompanyId]);

  const handleSave = async () => {
    if (!userProfile?.activeCompanyId || !user || !providerId || !nombre.trim() || !ruc.trim() || !email.trim()) {
      toast({
        variant: 'destructive',
        title: 'Campos incompletos',
        description: 'Completa los campos obligatorios del proveedor.',
      });
      return;
    }

    setIsSaving(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/proveedores/${providerId}/update`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId: userProfile.activeCompanyId,
          nombre: nombre.trim(),
          tipoId,
          ruc: ruc.trim(),
          email: email.trim(),
          telefono: telefono.trim() || '',
          direccion: direccion.trim() || '',
          estado,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo actualizar el proveedor.');

      toast({
        title: 'Proveedor actualizado',
        description: `Se actualizó ${nombre.trim()} correctamente.`,
      });
      router.push('/proveedores');
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al actualizar',
        description: error.message || 'No se pudo actualizar el proveedor.',
      });
    } finally {
      setIsSaving(false);
    }
  };
  const ultimaCompra = compras[0] ?? null;
  const ultimoItem = ultimaCompra?.items?.[0] ?? null;

  if (isLoading) {
    return (
      <div className="flex-1 space-y-6 p-4 sm:p-6 md:p-8">
        <Skeleton className="h-10 w-1/2" />
        <Skeleton className="h-6 w-1/3" />
        <Card>
          <CardHeader>
            <Skeleton className="h-8 w-1/4" />
          </CardHeader>
          <CardContent className="space-y-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-24 w-full" />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!provider) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted/40">
        <Card className="w-full max-w-md">
          <CardContent className="space-y-4 p-6 text-center">
            <p className="font-medium">Proveedor no encontrado</p>
            <Button asChild>
              <Link href="/proveedores">Volver a proveedores</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen w-full flex-col bg-muted/40">
      <div className="flex-1 space-y-6 p-4 sm:p-6 md:p-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-headline text-3xl font-bold">Editar Proveedor</h1>
            <p className="text-muted-foreground">
              Actualiza la información de {provider.nombre}.
            </p>
          </div>
          <Button variant="ghost" asChild>
            <Link href="/proveedores">
              <X className="mr-2 h-4 w-4" />
              Cancelar
            </Link>
          </Button>
        </div>

        <Card>
          <CardHeader className="flex flex-row items-center gap-3">
            <User className="h-6 w-6" />
            <CardTitle className="font-headline text-xl">Información del Proveedor</CardTitle>
          </CardHeader>
          <CardContent>
            <form className="grid gap-6 md:grid-cols-2">
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="nombre">Nombre Completo o Razón Social *</Label>
                <Input id="nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="tipo-id">Tipo de Identificación</Label>
                <Select value={tipoId} onValueChange={(value) => setTipoId(value as typeof tipoId)}>
                  <SelectTrigger id="tipo-id">
                    <SelectValue placeholder="Seleccionar tipo" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ruc">RUC</SelectItem>
                    <SelectItem value="cedula">Cédula</SelectItem>
                    <SelectItem value="pasaporte">Pasaporte</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="ruc">Número de Identificación *</Label>
                <Input id="ruc" value={ruc} onChange={(e) => setRuc(e.target.value)} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="email">Correo Electrónico *</Label>
                <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="telefono">Teléfono</Label>
                <Input id="telefono" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="estado">Estado</Label>
                <Select value={estado} onValueChange={(value) => setEstado(value as typeof estado)}>
                  <SelectTrigger id="estado">
                    <SelectValue placeholder="Seleccionar estado" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Activo">Activo</SelectItem>
                    <SelectItem value="Inactivo">Inactivo</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="direccion">Dirección</Label>
                <Textarea
                  id="direccion"
                  value={direccion}
                  onChange={(e) => setDireccion(e.target.value)}
                  className="min-h-[80px]"
                />
              </div>
            </form>
          </CardContent>
          <CardFooter className="border-t px-6 py-4">
            <Button
              onClick={handleSave}
              disabled={isSaving}
              className="ml-auto rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90"
            >
              <Save className="mr-2 h-4 w-4" />
              {isSaving ? 'Actualizando...' : 'Actualizar Proveedor'}
            </Button>
          </CardFooter>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="font-headline text-xl">Compras y cuentas por pagar</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-4 md:grid-cols-4">
              <ProviderMetric label="Compras" value={loadingCompras ? '...' : String(purchaseTotals.count)} />
              <ProviderMetric label="Total comprado" value={loadingCompras ? '...' : formatCurrency(purchaseTotals.totalComprado)} />
              <ProviderMetric label="Pagado" value={loadingCompras ? '...' : formatCurrency(purchaseTotals.totalPagado)} />
              <ProviderMetric label="Saldo pendiente" value={loadingCompras ? '...' : formatCurrency(purchaseTotals.saldoPendiente)} danger />
            </div>

            {ultimaCompra && (
              <div className="rounded-md border p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">Ultima compra</p>
                    <p className="text-muted-foreground">
                      {ultimaCompra.numeroDocumento || 'Sin documento'} | {ultimaCompra.fecha || 'Sin fecha'}
                    </p>
                  </div>
                  <Badge variant={compraBalance(ultimaCompra) > 0 ? 'outline' : 'default'}>
                    {ultimaCompra.estado || 'Sin estado'}
                  </Badge>
                </div>
                <Separator className="my-3" />
                <div className="grid gap-3 md:grid-cols-3">
                  <span>Total: {formatCurrency(ultimaCompra.total)}</span>
                  <span>Saldo: {formatCurrency(compraBalance(ultimaCompra))}</span>
                  <span>
                    Ultimo precio: {ultimoItem?.nombre || 'Sin producto'}{' '}
                    {ultimoItem ? formatCurrency(ultimoItem.precioCompra) : ''}
                  </span>
                </div>
                <div className="mt-3 flex justify-end">
                  <Button asChild variant="outline" size="sm" className="rounded-[3px]">
                    <Link href={`/compras/${ultimaCompra.id}`}>Abrir compra</Link>
                  </Button>
                </div>
              </div>
            )}

            {compras.length > 0 ? (
              <div className="grid gap-3 md:grid-cols-2">
                {compras.slice(0, 6).map((compra) => (
                  <div key={compra.id} className="rounded-md border p-3 text-sm">
                    <div className="flex justify-between gap-3">
                      <div>
                        <p className="font-medium">{compra.numeroDocumento || 'Sin documento'}</p>
                        <p className="text-xs text-muted-foreground">{compra.fecha || 'Sin fecha'}</p>
                      </div>
                      <span className={compraBalance(compra) > 0 ? 'font-semibold text-red-600' : 'font-semibold text-green-700'}>
                        {formatCurrency(compraBalance(compra))}
                      </span>
                    </div>
                    <div className="mt-2 flex justify-between gap-3 text-xs text-muted-foreground">
                      <span>Total {formatCurrency(compra.total)}</span>
                      <Link className="text-primary" href={`/compras/${compra.id}`}>
                        Ver ficha
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
                Este proveedor aun no tiene compras registradas.
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function ProviderMetric({
  label,
  value,
  danger = false,
}: {
  label: string;
  value: string;
  danger?: boolean;
}) {
  return (
    <div className="rounded-md border bg-card p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className={danger ? 'mt-1 text-xl font-bold text-red-600' : 'mt-1 text-xl font-semibold'}>
        {value}
      </p>
    </div>
  );
}
