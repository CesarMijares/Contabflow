'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardFooter,
} from '@/components/ui/card';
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

// Mock data - replace with Firebase data later
const proveedores = [
  {
    id: 'prov_1',
    nombre: 'Office Supplies Co.',
    ruc: '0987654321001',
    email: 'sales@officesupplies.com',
    telefono: '042123456',
    estado: 'Activo',
    tipoId: 'ruc',
    direccion: 'Av. Principal 123',
  },
  {
    id: 'prov_2',
    nombre: 'Marketing Digital Pro',
    ruc: '0912345678001',
    email: 'contact@marketingpro.com',
    telefono: '042789012',
    estado: 'Activo',
    tipoId: 'ruc',
    direccion: 'Av. Secundaria 456',
  },
  {
    id: 'prov_3',
    nombre: 'Limpieza Total S.A.',
    ruc: '0955544332001',
    email: 'info@limpiezatotal.com',
    telefono: '042333444',
    estado: 'Inactivo',
    tipoId: 'ruc',
    direccion: 'Av. Terciaria 789',
  },
];

const getProviderById = (id: string) => proveedores.find((c) => c.id === id);

export default function EditarProveedorPage() {
  const router = useRouter();
  const params = useParams();
  const [provider, setProvider] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const id = Array.isArray(params.id) ? params.id[0] : params.id;
    if (id) {
      const foundProvider = getProviderById(id);
      if (foundProvider) {
        setProvider(foundProvider);
      } else {
        router.push('/proveedores');
      }
      setIsLoading(false);
    }
  }, [params.id, router]);
  
  if (isLoading) {
    return (
        <div className="flex-1 space-y-6 p-4 sm:p-6 md:p-8">
            <Skeleton className="h-10 w-1/2" />
            <Skeleton className="h-6 w-1/3" />
            <Card>
                <CardHeader><Skeleton className="h-8 w-1/4" /></CardHeader>
                <CardContent className="space-y-4">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-24 w-full" />
                </CardContent>
            </Card>
        </div>
    )
  }

  if (!provider) {
    return null;
  }

  return (
    <div className="flex min-h-screen w-full flex-col bg-muted/40">
      <div className="flex-1 space-y-6 p-4 sm:p-6 md:p-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-headline text-3xl font-bold">
              Editar Proveedor
            </h1>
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
            <CardTitle className="font-headline text-xl">
              Información del Proveedor
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form className="grid gap-6 md:grid-cols-2">
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="nombre">Nombre Completo o Razón Social *</Label>
                <Input id="nombre" defaultValue={provider.nombre} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="tipo-id">Tipo de Identificación</Label>
                <Select defaultValue={provider.tipoId}>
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
                <Input id="ruc" defaultValue={provider.ruc} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="email">Correo Electrónico *</Label>
                <Input id="email" type="email" defaultValue={provider.email} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="telefono">Teléfono</Label>
                <Input id="telefono" defaultValue={provider.telefono} />
              </div>

              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="direccion">Dirección</Label>
                <Textarea
                  id="direccion"
                  defaultValue={provider.direccion}
                  className="min-h-[80px]"
                />
              </div>
            </form>
          </CardContent>
          <CardFooter className="border-t px-6 py-4">
            <Button className="ml-auto bg-[#1e61f0] hover:bg-[#1e61f0]/90 rounded-[3px]">
              <Save className="mr-2 h-4 w-4" />
              Actualizar Proveedor
            </Button>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
