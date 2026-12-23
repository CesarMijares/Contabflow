'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { UserPlus, Save, X } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { UbicacionFields } from '@/components/clientes/ubicacion-fields';
import type { Ubicacion } from '@/lib/ubicaciones';

export default function NuevoClientePage() {
  const router = useRouter();
  const { toast } = useToast();
  const { userProfile, user } = useAuth();

  const [nombre, setNombre] = useState('');
  const [tipoId, setTipoId] = useState<'ruc' | 'cedula' | 'pasaporte'>('ruc');
  const [ruc, setRuc] = useState('');
  const [email, setEmail] = useState('');
  const [telefono, setTelefono] = useState('');
  const [direccion, setDireccion] = useState('');
  const [ubicacion, setUbicacion] = useState<Ubicacion | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    if (!nombre.trim() || !ruc.trim()) {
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

    if (!userProfile?.activeCompanyId || !user) {
      toast({
        variant: 'destructive',
        title: 'Empresa no disponible',
        description: 'No hay una empresa activa para guardar el cliente.',
      });
      return;
    }

    setIsSaving(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/clientes/create', {
        method: 'POST',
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
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo guardar el cliente.');

      toast({
        title: 'Cliente guardado',
        description: `${nombre.trim()} fue añadido correctamente.`,
      });
      router.push('/clientes');
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al guardar',
        description: error.message || 'No se pudo guardar el cliente.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="flex min-h-screen w-full flex-col bg-muted/40">
      <div className="flex-1 space-y-6 p-4 sm:p-6 md:p-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-headline text-3xl font-bold">Crear Nuevo Cliente</h1>
            <p className="text-muted-foreground">Añade un nuevo cliente a tu cartera.</p>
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
            <UserPlus className="h-6 w-6" />
            <CardTitle className="font-headline text-xl">Información del Cliente</CardTitle>
          </CardHeader>
          <CardContent>
            <form className="grid gap-6 md:grid-cols-2">
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="nombre">Nombre Completo o Razón Social *</Label>
                <Input
                  id="nombre"
                  placeholder="Nombre del cliente"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                />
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
                <Input
                  id="ruc"
                  placeholder="Identificación"
                  value={ruc}
                  onChange={(e) => setRuc(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="email">Correo Electrónico</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="cliente@empresa.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">Sin correo, entrégale la factura impresa o por WhatsApp.</p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="telefono">Teléfono</Label>
                <Input
                  id="telefono"
                  placeholder="Teléfono"
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                />
              </div>

              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="direccion">Dirección</Label>
                <Textarea
                  id="direccion"
                  placeholder="Dirección del cliente"
                  className="min-h-[80px]"
                  value={direccion}
                  onChange={(e) => setDireccion(e.target.value)}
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
              {isSaving ? 'Guardando...' : 'Guardar Cliente'}
            </Button>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
