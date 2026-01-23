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
const clientes = [
  {
    id: 'cli_1',
    nombre: 'Tech Solutions Inc.',
    ruc: '0991234567001',
    email: 'contact@techsolutions.com',
    telefono: '042555123',
    estado: 'Activo',
    tipoId: 'ruc',
    direccion: 'Av. 9 de Octubre 100 y Malecón',
  },
  {
    id: 'cli_2',
    nombre: 'Innovate Corp.',
    ruc: '0998765432001',
    email: 'info@innovatecorp.com',
    telefono: '042555456',
    estado: 'Activo',
    tipoId: 'ruc',
    direccion: 'Av. Francisco de Orellana 200',
  },
  {
    id: 'cli_3',
    nombre: 'Global Services Ltd.',
    ruc: '0991122334001',
    email: 'support@globalservices.com',
    telefono: '042555789',
    estado: 'Inactivo',
    tipoId: 'ruc',
    direccion: 'Av. de las Américas 300',
  },
];

const getClientById = (id: string) => clientes.find((c) => c.id === id);

export default function EditarClientePage() {
  const router = useRouter();
  const params = useParams();
  const [client, setClient] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const id = Array.isArray(params.id) ? params.id[0] : params.id;
    if (id) {
      const foundClient = getClientById(id);
      if (foundClient) {
        setClient(foundClient);
      } else {
        router.push('/clientes');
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

  if (!client) {
    return null;
  }

  return (
    <div className="flex min-h-screen w-full flex-col bg-muted/40">
      <div className="flex-1 space-y-6 p-4 sm:p-6 md:p-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-headline text-3xl font-bold">
              Editar Cliente
            </h1>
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
            <CardTitle className="font-headline text-xl">
              Información del Cliente
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form className="grid gap-6 md:grid-cols-2">
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="nombre">Nombre Completo o Razón Social *</Label>
                <Input id="nombre" defaultValue={client.nombre} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="tipo-id">Tipo de Identificación</Label>
                <Select defaultValue={client.tipoId}>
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
                <Input id="ruc" defaultValue={client.ruc} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="email">Correo Electrónico *</Label>
                <Input id="email" type="email" defaultValue={client.email} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="telefono">Teléfono</Label>
                <Input id="telefono" defaultValue={client.telefono} />
              </div>

              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="direccion">Dirección</Label>
                <Textarea
                  id="direccion"
                  defaultValue={client.direccion}
                  className="min-h-[80px]"
                />
              </div>
            </form>
          </CardContent>
          <CardFooter className="border-t px-6 py-4">
            <Button className="ml-auto bg-[#1e61f0] hover:bg-[#1e61f0]/90 rounded-[3px]">
              <Save className="mr-2 h-4 w-4" />
              Actualizar Cliente
            </Button>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
