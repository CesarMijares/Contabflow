'use client';

import { useState, useEffect } from 'react';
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
import { addDoc, collection, serverTimestamp, query, where, getDocs, orderBy } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useToast } from '@/hooks/use-toast';

interface CuentaPadre {
  id: string;
  codigo: string;
  nombre: string;
}

export default function NuevaCuentaPage() {
  const router = useRouter();
  const { userProfile, user } = useAuth();
  const { toast } = useToast();

  // Estados del formulario
  const [loading, setLoading] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [nombre, setNombre] = useState('');
  const [tipoCuenta, setTipoCuenta] = useState('');
  const [cuentaPadreId, setCuentaPadreId] = useState('');
  const [nivelCuenta, setNivelCuenta] = useState('detalle');
  const [descripcion, setDescripcion] = useState('');
  const [cuentasPadre, setCuentasPadre] = useState<CuentaPadre[]>([]);

  // Cargar cuentas padre disponibles
  useEffect(() => {
    if (userProfile?.activeCompanyId) {
      loadCuentasPadre();
    }
  }, [userProfile?.activeCompanyId]);

  const loadCuentasPadre = async () => {
    if (!userProfile?.activeCompanyId) return;

    try {
      const q = query(
        collection(db, 'planCuentas'),
        where('companyId', '==', userProfile.activeCompanyId),
        where('esAcumulativa', '==', true),
        orderBy('codigo', 'asc')
      );

      const snapshot = await getDocs(q);
      const cuentas = snapshot.docs.map(doc => ({
        id: doc.id,
        codigo: doc.data().codigo,
        nombre: doc.data().nombre,
      })) as CuentaPadre[];

      setCuentasPadre(cuentas);
    } catch (error) {
      console.error('Error cargando cuentas padre:', error);
    }
  };

  // Determinar naturaleza automáticamente según tipo
  const getNaturaleza = (tipo: string): 'deudora' | 'acreedora' => {
    const naturalezas: Record<string, 'deudora' | 'acreedora'> = {
      activo: 'deudora',
      gasto: 'deudora',
      pasivo: 'acreedora',
      patrimonio: 'acreedora',
      ingreso: 'acreedora',
    };
    return naturalezas[tipo] || 'deudora';
  };

  // Calcular nivel automáticamente
  const calcularNivel = (codigoCuenta: string): number => {
    const partes = codigoCuenta.split('.');
    return partes.length;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validaciones
    if (!codigo.trim()) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'El código de cuenta es requerido',
      });
      return;
    }

    if (!nombre.trim()) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'El nombre de la cuenta es requerido',
      });
      return;
    }

    if (!tipoCuenta) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Debe seleccionar un tipo de cuenta',
      });
      return;
    }

    if (!userProfile?.activeCompanyId || !user) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No hay empresa activa',
      });
      return;
    }

    setLoading(true);

    try {
      // Crear objeto de cuenta
      const nuevaCuenta = {
        codigo: codigo.trim(),
        nombre: nombre.trim(),
        tipoCuenta,
        naturaleza: getNaturaleza(tipoCuenta),
        nivel: calcularNivel(codigo),
        cuentaPadre: cuentaPadreId || null,
        esAcumulativa: nivelCuenta === 'grupo',
        estado: 'activa',
        saldo: 0,
        descripcion: descripcion.trim() || null,
        companyId: userProfile.activeCompanyId,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
      };

      // Guardar en Firestore
      await addDoc(collection(db, 'planCuentas'), nuevaCuenta);

      toast({
        title: 'Éxito',
        description: `Cuenta ${codigo} creada correctamente`,
      });

      // Redirigir al listado
      router.push('/plan-de-cuentas');
    } catch (error) {
      console.error('Error guardando cuenta:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No se pudo guardar la cuenta. Intente nuevamente.',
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
          <Button variant="ghost" asChild disabled={loading}>
            <Link href="/plan-de-cuentas">
              <X className="mr-2 h-4 w-4" />
              Cancelar
            </Link>
          </Button>
'use client';

import { useState, useEffect } from 'react';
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
import { addDoc, collection, serverTimestamp, query, where, getDocs, orderBy } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useToast } from '@/hooks/use-toast';

interface CuentaPadre {
  id: string;
  codigo: string;
  nombre: string;
}

export default function NuevaCuentaPage() {
  const router = useRouter();
  const { userProfile, user } = useAuth();
  const { toast } = useToast();

  // Estados del formulario
  const [loading, setLoading] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [nombre, setNombre] = useState('');
  const [tipoCuenta, setTipoCuenta] = useState('');
  const [cuentaPadreId, setCuentaPadreId] = useState('');
  const [nivelCuenta, setNivelCuenta] = useState('detalle');
  const [descripcion, setDescripcion] = useState('');
  const [cuentasPadre, setCuentasPadre] = useState<CuentaPadre[]>([]);

  // Cargar cuentas padre disponibles
  useEffect(() => {
    if (userProfile?.activeCompanyId) {
      loadCuentasPadre();
    }
  }, [userProfile?.activeCompanyId]);

  const loadCuentasPadre = async () => {
    if (!userProfile?.activeCompanyId) return;

    try {
      const q = query(
        collection(db, 'planCuentas'),
        where('companyId', '==', userProfile.activeCompanyId),
        where('esAcumulativa', '==', true),
        orderBy('codigo', 'asc')
      );

      const snapshot = await getDocs(q);
      const cuentas = snapshot.docs.map(doc => ({
        id: doc.id,
        codigo: doc.data().codigo,
        nombre: doc.data().nombre,
      })) as CuentaPadre[];

      setCuentasPadre(cuentas);
    } catch (error) {
      console.error('Error cargando cuentas padre:', error);
    }
  };

  // Determinar naturaleza automáticamente según tipo
  const getNaturaleza = (tipo: string): 'deudora' | 'acreedora' => {
    const naturalezas: Record<string, 'deudora' | 'acreedora'> = {
      activo: 'deudora',
      gasto: 'deudora',
      pasivo: 'acreedora',
      patrimonio: 'acreedora',
      ingreso: 'acreedora',
    };
    return naturalezas[tipo] || 'deudora';
  };

  // Calcular nivel automáticamente
  const calcularNivel = (codigoCuenta: string): number => {
    const partes = codigoCuenta.split('.');
    return partes.length;
  };

  const handleSubmit = async () => {
    // Validaciones
    if (!codigo.trim()) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'El código de cuenta es requerido',
      });
      return;
    }

    if (!nombre.trim()) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'El nombre de la cuenta es requerido',
      });
      return;
    }

    if (!tipoCuenta) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Debe seleccionar un tipo de cuenta',
      });
      return;
    }

    if (!userProfile?.activeCompanyId || !user) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No hay empresa activa',
      });
      return;
    }

    setLoading(true);

    try {
      // Crear objeto de cuenta
      const nuevaCuenta = {
        codigo: codigo.trim(),
        nombre: nombre.trim(),
        tipoCuenta,
        naturaleza: getNaturaleza(tipoCuenta),
        nivel: calcularNivel(codigo),
        cuentaPadre: cuentaPadreId || null,
        esAcumulativa: nivelCuenta === 'grupo',
        estado: 'activa',
        saldo: 0,
        descripcion: descripcion.trim() || null,
        companyId: userProfile.activeCompanyId,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
      };

      // Guardar en Firestore
      await addDoc(collection(db, 'planCuentas'), nuevaCuenta);

      toast({
        title: 'Éxito',
        description: `Cuenta ${codigo} creada correctamente`,
      });

      // Redirigir al listado
      router.push('/plan-de-cuentas');
    } catch (error) {
      console.error('Error guardando cuenta:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No se pudo guardar la cuenta. Intente nuevamente.',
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
                  placeholder="Ej: Caja General" 
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { BookCopy, X, FileCheck2 } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { addDoc, collection, serverTimestamp, query, where, getDocs, orderBy } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useToast } from '@/hooks/use-toast';

interface CuentaPadre {
  id: string;
  codigo: string;
  nombre: string;
}

export default function NuevaCuentaPage() {
  const router = useRouter();
  const { userProfile, user } = useAuth();
  const { toast } = useToast();

  const [loading, setLoading] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [nombre, setNombre] = useState('');
  const [tipoCuenta, setTipoCuenta] = useState('');
  const [cuentaPadreId, setCuentaPadreId] = useState('');
  const [nivelCuenta, setNivelCuenta] = useState('detalle');
  const [descripcion, setDescripcion] = useState('');
  const [cuentasPadre, setCuentasPadre] = useState<CuentaPadre[]>([]);

  useEffect(() => {
    if (userProfile?.activeCompanyId) {
      loadCuentasPadre();
    }
  }, [userProfile?.activeCompanyId]);

  const loadCuentasPadre = async () => {
    if (!userProfile?.activeCompanyId) return;
    try {
      const q = query(
        collection(db, 'planCuentas'),
        where('companyId', '==', userProfile.activeCompanyId),
        where('esAcumulativa', '==', true),
        orderBy('codigo', 'asc')
      );
      const snapshot = await getDocs(q);
      const cuentas = snapshot.docs.map(doc => ({
        id: doc.id,
        codigo: doc.data().codigo,
        nombre: doc.data().nombre,
      })) as CuentaPadre[];
      setCuentasPadre(cuentas);
    } catch (error) {
      console.error('Error cargando cuentas padre:', error);
    }
  };

  const getNaturaleza = (tipo: string): 'deudora' | 'acreedora' => {
    const naturalezas: Record<string, 'deudora' | 'acreedora'> = {
      activo: 'deudora',
      gasto: 'deudora',
      pasivo: 'acreedora',
      patrimonio: 'acreedora',
      ingreso: 'acreedora',
    };
    return naturalezas[tipo] || 'deudora';
  };

  const calcularNivel = (codigoCuenta: string): number => {
    const partes = codigoCuenta.split('.');
    return partes.length;
  };

  const handleSubmit = async () => {
    if (!codigo.trim()) {
      toast({ variant: 'destructive', title: 'Error', description: 'El código de cuenta es requerido' });
      return;
    }
    if (!nombre.trim()) {
      toast({ variant: 'destructive', title: 'Error', description: 'El nombre de la cuenta es requerido' });
      return;
    }
    if (!tipoCuenta) {
      toast({ variant: 'destructive', title: 'Error', description: 'Debe seleccionar un tipo de cuenta' });
      return;
    }
    if (!userProfile?.activeCompanyId || !user) {
      toast({ variant: 'destructive', title: 'Error', description: 'No hay empresa activa' });
      return;
    }

    setLoading(true);
    try {
      const nuevaCuenta = {
        codigo: codigo.trim(),
        nombre: nombre.trim(),
        tipoCuenta,
        naturaleza: getNaturaleza(tipoCuenta),
        nivel: calcularNivel(codigo),
        cuentaPadre: cuentaPadreId || null,
        esAcumulativa: nivelCuenta === 'grupo',
        estado: 'activa',
        saldo: 0,
        descripcion: descripcion.trim() || null,
        companyId: userProfile.activeCompanyId,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
      };
      await addDoc(collection(db, 'planCuentas'), nuevaCuenta);
      toast({ title: 'Éxito', description: `Cuenta ${codigo} creada correctamente` });
      router.push('/plan-de-cuentas');
    } catch (error) {
      console.error('Error guardando cuenta:', error);
      toast({ variant: 'destructive', title: 'Error', description: 'No se pudo guardar la cuenta. Intente nuevamente.' });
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
                <Input id="codigo" placeholder="Ej: 1.1.01.001" value={codigo} onChange={(e) => setCodigo(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="nombre">Nombre de la Cuenta *</Label>
                <Input id="nombre" placeholder="Ej: Caja General" value={nombre} onChange={(e) => setNombre(e.target.value)} />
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
                <Select value={cuentaPadreId} onValueChange={setCuentaPadreId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Seleccione una cuenta padre" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">Sin cuenta padre</SelectItem>
                    {cuentasPadre.map((cuenta) => (
                      <SelectItem key={cuenta.id} value={cuenta.id}>
                        {cuenta.codigo} - {cuenta.nombre}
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
                <Textarea id="descripcion" placeholder="Describe el propósito de esta cuenta" className="min-h-[100px]" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
              </div>
            </form>
          </CardContent>
          <CardFooter className="border-t px-6 py-4">
            <div className="flex w-full justify-end gap-3">
              <Button variant="ghost" asChild>
                <Link href="/plan-de-cuentas">Cancelar</Link>
              </Button>
              <Button className="bg-[#1e61f0] hover:bg-[#1e61f0]/90" onClick={handleSubmit} disabled={loading}>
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
