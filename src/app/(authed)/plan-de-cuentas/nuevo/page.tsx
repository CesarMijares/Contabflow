'use client';

import Link from 'next/link';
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
  BookCopy,
  Save,
  X,
  FileCheck2,
} from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';


export default function NuevaCuentaPage() {

  return (
    <div className="flex min-h-screen w-full flex-col bg-muted/40">
      <div className="flex-1 space-y-6 p-4 sm:p-6 md:p-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-headline text-3xl font-bold">
              Crear Nueva Cuenta
            </h1>
            <p className="text-muted-foreground">
              Añade una nueva cuenta a tu plan contable.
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
            <CardTitle className="font-headline text-xl">
              Detalles de la Cuenta
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form className="grid gap-6 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="codigo">Código de la Cuenta *</Label>
                <Input id="codigo" placeholder="Ej: 1.1.01.001" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="nombre">Nombre de la Cuenta *</Label>
                <Input id="nombre" placeholder="Ej: Caja General" />
              </div>
              <div className="space-y-2">
                <Label>Tipo de Cuenta *</Label>
                <Select>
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
                <Label>Cuenta Padre (Opcional)</Label>
                <Select>
                  <SelectTrigger>
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import Link from 'next/link';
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
  BookCopy,
  X,
  FileCheck2,
} from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useToast } from '@/hooks/use-toast';

export default function NuevaCuentaPage() {
  const router = useRouter();
  const { userProfile, user } = useAuth();
  const { toast } = useToast();

  const [loading, setLoading] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [nombre, setNombre] = useState('');
  const [tipoCuenta, setTipoCuenta] = useState('');
  const [cuentaPadre, setCuentaPadre] = useState('');
  const [nivelCuenta, setNivelCuenta] = useState('detalle');
  const [descripcion, setDescripcion] = useState('');

  const handleGuardar = async () => {
    // Validaciones básicas
    if (!codigo.trim() || !nombre.trim() || !tipoCuenta) {
      toast({
        variant: 'destructive',
        title: 'Campos requeridos',
        description: 'Complete el Código, Nombre y Tipo de Cuenta',
      });
      return;
    }

    if (!userProfile?.activeCompanyId || !user) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No hay empresa activa. Por favor selecciona una empresa.',
      });
      return;
    }

    setLoading(true);

    try {
      // Obtener token de autenticación
      const token = await user.getIdToken();

      // Llamar a la API route
      const response = await fetch('/api/plan-cuentas', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          codigo: codigo.trim(),
          nombre: nombre.trim(),
          tipoCuenta,
          cuentaPadre: cuentaPadre || null,
          nivelCuenta,
          descripcion: descripcion.trim() || null,
          companyId: userProfile.activeCompanyId,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Error al guardar la cuenta');
      }

      // Éxito
      toast({
        title: '✅ Cuenta creada correctamente',
        description: `La cuenta ${codigo} - ${nombre} fue guardada exitosamente`,
      });

      // Redirigir al listado
      setTimeout(() => {
        router.push('/plan-de-cuentas');
      }, 1000);

    } catch (error: any) {
      console.error('Error guardando cuenta:', error);
      toast({
        variant: 'destructive',
        title: '❌ Error al guardar',
        description: error.message || 'No se pudo guardar la cuenta. Intente nuevamente.',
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
            <h1 className="font-headline text-3xl font-bold">
              Crear Nueva Cuenta
            </h1>
            <p className="text-muted-foreground">
              Añade una nueva cuenta a tu plan contable.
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
            <CardTitle className="font-headline text-xl">
              Detalles de la Cuenta
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid gap-6 md:grid-cols-2">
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
                <Label>Cuenta Padre (Opcional)</Label>
                <Select value={cuentaPadre} onValueChange={setCuentaPadre}>
                  <SelectTrigger>
                    <SelectValue placeholder="Seleccione una cuenta padre" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">Sin cuenta padre</SelectItem>
                    <SelectItem value="1.2.01">1.2.01 - Inventario</SelectItem>
                    <SelectItem value="1.1.01">1.1.01 - Caja y Bancos</SelectItem>
                    <SelectItem value="2.1.01">2.1.01 - Cuentas por Pagar</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label>Nivel de la Cuenta *</Label>
                <RadioGroup value={nivelCuenta} onValueChange={setNivelCuenta} className="flex gap-4">
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="grupo" id="grupo" />
                    <Label htmlFor="grupo" className="font-normal">Cuenta de Grupo</Label>
                  </div>
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="detalle" id="detalle" />
                    <Label htmlFor="detalle" className="font-normal">Cuenta de Detalle</Label>
                  </div>
                </RadioGroup>
                <p className="text-xs text-muted-foreground mt-2">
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
            </div>
          </CardContent>
          <CardFooter className="border-t px-6 py-4">
            <div className="flex w-full justify-end gap-3">
              <Button variant="ghost" asChild>
                <Link href="/plan-de-cuentas">
                  Cancelar
                </Link>
              </Button>
              <Button
                type="button"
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
