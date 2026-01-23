'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardFooter
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  UserPlus,
  Save,
  X,
} from 'lucide-react';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
  } from '@/components/ui/select';
import { useProveedores, type Proveedor } from '@/contexts/proveedores-context';
import { useToast } from '@/hooks/use-toast';

export default function NuevoProveedorPage() {
  const router = useRouter();
  const { addProveedor } = useProveedores();
  const { toast } = useToast();

  const [nombre, setNombre] = useState('');
  const [tipoId, setTipoId] = useState<'ruc' | 'cedula' | 'pasaporte'>('ruc');
  const [ruc, setRuc] = useState('');
  const [email, setEmail] = useState('');
  const [telefono, setTelefono] = useState('');
  const [direccion, setDireccion] = useState('');

  const handleSave = () => {
    if (!nombre || !ruc || !email) {
      toast({
        variant: "destructive",
        title: "Campos incompletos",
        description: "Por favor, completa los campos obligatorios (*).",
      });
      return;
    }
    
    const newProvider: Omit<Proveedor, 'id' | 'estado'> = {
      nombre,
      tipoId,
      ruc,
      email,
      telefono,
      direccion,
    };
    
    addProveedor(newProvider);
    
    toast({
      title: "Proveedor guardado",
      description: `${nombre} ha sido añadido a tu lista de proveedores.`,
    });
    
    router.push('/proveedores');
  };

  return (
    <div className="flex min-h-screen w-full flex-col bg-muted/40">
      <div className="flex-1 space-y-6 p-4 sm:p-6 md:p-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-headline text-3xl font-bold">
              Crear Nuevo Proveedor
            </h1>
            <p className="text-muted-foreground">
              Añade un nuevo proveedor a tu lista.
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
            <UserPlus className="h-6 w-6" />
            <CardTitle className="font-headline text-xl">
              Información del Proveedor
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form className="grid gap-6 md:grid-cols-2">
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="nombre">Nombre Completo o Razón Social *</Label>
                <Input id="nombre" placeholder="Ej: Office Supplies Co." value={nombre} onChange={(e) => setNombre(e.target.value)} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="tipo-id">Tipo de Identificación</Label>
                <Select value={tipoId} onValueChange={(value) => setTipoId(value as any)}>
                    <SelectTrigger id="tipo-id">
                        <SelectValue placeholder="Seleccionar tipo"/>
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
                <Input id="ruc" placeholder="Ej: 0987654321001" value={ruc} onChange={(e) => setRuc(e.target.value)} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="email">Correo Electrónico *</Label>
                <Input id="email" type="email" placeholder="Ej: sales@officesupplies.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="telefono">Teléfono</Label>
                <Input id="telefono" placeholder="Ej: 042123456" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
              </div>
              
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="direccion">Dirección</Label>
                <Textarea
                  id="direccion"
                  placeholder="Av. Principal 123"
                  className="min-h-[80px]"
                  value={direccion} 
                  onChange={(e) => setDireccion(e.target.value)}
                />
              </div>

            </form>
          </CardContent>
          <CardFooter className="border-t px-6 py-4">
            <Button onClick={handleSave} className="ml-auto bg-[#1e61f0] hover:bg-[#1e61f0]/90 rounded-[3px]">
              <Save className="mr-2 h-4 w-4" />
              Guardar Proveedor
            </Button>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
