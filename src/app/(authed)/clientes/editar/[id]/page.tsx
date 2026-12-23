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
import { UbicacionFields } from '@/components/clientes/ubicacion-fields';
import type { Ubicacion } from '@/lib/ubicaciones';
import { useToast } from '@/hooks/use-toast';

type Cliente = {
  id: string;
  nombre: string;
  ruc: string;
  email: string;
  telefono?: string;
  estado: 'Activo' | 'Inactivo';
  tipoId: 'ruc' | 'cedula' | 'pasaporte';
  direccion?: string;
  ubicacion?: Ubicacion | null;
};

export default function EditarClientePage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const clientId = typeof params?.id === 'string' ? params.id : '';
  const { userProfile, user } = useAuth();
  const { toast } = useToast();

  const [client, setClient] = useState<Cliente | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [nombre, setNombre] = useState('');
  const [tipoId, setTipoId] = useState<'ruc' | 'cedula' | 'pasaporte'>('ruc');
  const [ruc, setRuc] = useState('');
  const [email, setEmail] = useState('');
  const [telefono, setTelefono] = useState('');
  const [direccion, setDireccion] = useState('');
  const [estado, setEstado] = useState<'Activo' | 'Inactivo'>('Activo');
  const [ubicacion, setUbicacion] = useState<Ubicacion | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const loadClient = useCallback(async () => {
    if (!userProfile?.activeCompanyId || !user || !clientId) {
      setClient(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/clientes/${clientId}?companyId=${encodeURIComponent(userProfile.activeCompanyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo cargar el cliente.');
      }
      setClient(result.cliente ?? null);
    } catch (error: any) {
      setClient(null);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo cargar el cliente.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [clientId, toast, user, userProfile?.activeCompanyId]);

  useEffect(() => {
    void loadClient();
  }, [loadClient]);

  useEffect(() => {
    if (!client) return;
    setNombre(client.nombre ?? '');
    setTipoId(client.tipoId ?? 'ruc');
    setRuc(client.ruc ?? '');
    setEmail(client.email ?? '');
    setTelefono(client.telefono ?? '');
    setDireccion(client.direccion ?? '');
    setEstado(client.estado ?? 'Activo');
    setUbicacion(client.ubicacion ?? null);
  }, [client]);

  const handleSave = async () => {
    if (!userProfile?.activeCompanyId || !user || !clientId || !nombre.trim() || !ruc.trim()) {
      toast({
        variant: 'destructive',
        title: 'Campos incompletos',
        description: 'Completa los campos obligatorios del cliente.',
      });
      return;
    }

    if (ubicacion && !ubicacion.pasilloId) {
      toast({ variant: 'destructive', title: 'Falta el pasillo', description: 'Elige el pasillo del cliente.' });
      return;
    }

    setIsSaving(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(`/api/clientes/${clientId}`, {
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
          ubicacion,
          estado,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo actualizar el cliente.');

      toast({
        title: 'Cliente actualizado',
        description: `Se actualizó ${nombre.trim()} correctamente.`,
      });
      router.push('/clientes');
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al actualizar',
        description: error.message || 'No se pudo actualizar el cliente.',
      });
    } finally {
      setIsSaving(false);
    }
  };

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

  if (!client) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted/40">
        <Card className="w-full max-w-md">
          <CardContent className="space-y-4 p-6 text-center">
            <p className="font-medium">Cliente no encontrado</p>
            <Button asChild>
              <Link href="/clientes">Volver a clientes</Link>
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
            <h1 className="font-headline text-3xl font-bold">Editar Cliente</h1>
            <p className="text-muted-foreground">
              Actualiza la información de {client.nombre}.
            </p>
          </div>
          <Button variant="ghost" asChild>
            <Link href="/clientes">
              <X className="mr-2 h-4 w-4" />
              Cancelar
            </Link>
          </Button>
        </div>

        <Card>
          <CardHeader className="flex flex-row items-center gap-3">
            <User className="h-6 w-6" />
            <CardTitle className="font-headline text-xl">Información del Cliente</CardTitle>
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
                <Label htmlFor="email">Correo Electrónico</Label>
                <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                <p className="text-xs text-muted-foreground">Sin correo, entrégale la factura impresa o por WhatsApp.</p>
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

              <UbicacionFields value={ubicacion} onChange={setUbicacion} />
            </form>
          </CardContent>
          <CardFooter className="border-t px-6 py-4">
            <Button
              onClick={handleSave}
              disabled={isSaving}
              className="ml-auto rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90"
            >
              <Save className="mr-2 h-4 w-4" />
              {isSaving ? 'Actualizando...' : 'Actualizar Cliente'}
            </Button>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
