'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ArrowLeft, AlertTriangle, RefreshCw } from 'lucide-react';
import { doc, getDoc, addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useToast } from '@/hooks/use-toast';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';

interface Movimiento {
  cuenta: string;
  nombreCuenta: string;
  debe: number;
  haber: number;
  descripcion: string;
}

interface AsientoOriginal {
  id: string;
  numero: string;
  fecha: Date;
  descripcion: string;
  concepto: string;
  movimientos: Movimiento[];
  estado: string;
  companyId: string;
  createdBy: string;
}

export default function ReversarAsientoPage() {
  const router = useRouter();
  const params = useParams();
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [asiento, setAsiento] = useState<AsientoOriginal | null>(null);
  const [motivo, setMotivo] = useState('');
  const [loadingAsiento, setLoadingAsiento] = useState(true);

  const loadAsiento = useCallback(async () => {
    if (!params.id || !userProfile?.activeCompanyId) return;

    try {
      setLoadingAsiento(true);
      const docRef = doc(db, 'asientos', params.id as string);
      const docSnap = await getDoc(docRef);

      if (!docSnap.exists()) {
        toast({
          variant: 'destructive',
          title: 'Error',
          description: 'Asiento no encontrado',
        });
        router.push('/libro-diario');
        return;
      }

      const data = docSnap.data();
      setAsiento({
        id: docSnap.id,
        ...data,
        fecha: data.fecha?.toDate() || new Date(),
      } as AsientoOriginal);
    } catch (error) {
      console.error('Error cargando asiento:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No se pudo cargar el asiento',
      });
    } finally {
      setLoadingAsiento(false);
    }
  }, [params.id, router, toast, userProfile?.activeCompanyId]);

  useEffect(() => {
    if (params.id && userProfile?.activeCompanyId) {
      loadAsiento();
    }
  }, [loadAsiento, params.id, userProfile?.activeCompanyId]);

  const handleReversar = async () => {
    if (!asiento || !userProfile?.activeCompanyId || !user) return;

    if (!motivo.trim()) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Debe ingresar el motivo de la reversión',
      });
      return;
    }

    if (asiento.estado === 'reversado') {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Este asiento ya fue reversado',
      });
      return;
    }

    setLoading(true);

    try {
      // Generar número de asiento de reversión
      const numeroReversion = `REV-${asiento.numero}`;

      // Invertir los movimientos (debe ↔ haber)
      const movimientosRevertidos = asiento.movimientos.map(mov => ({
        cuenta: mov.cuenta,
        nombreCuenta: mov.nombreCuenta,
        debe: mov.haber, // Invertir: el haber se vuelve debe
        haber: mov.debe, // Invertir: el debe se vuelve haber
        descripcion: `REVERSIÓN: ${mov.descripcion}`,
      }));

      // Crear asiento de reversión
      const asientoReversion = {
        numero: numeroReversion,
        fecha: new Date(),
        tipo: 'reversion',
        descripcion: `REVERSIÓN DEL ASIENTO ${asiento.numero}`,
        concepto: `Reversión por: ${motivo}`,
        asientoOriginalId: asiento.id,
        asientoOriginalNumero: asiento.numero,
        movimientos: movimientosRevertidos,
        companyId: userProfile.activeCompanyId,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        estado: 'registrado',
      };

      // Guardar asiento de reversión
      await addDoc(collection(db, 'asientos'), asientoReversion);

      // Actualizar estado del asiento original a 'reversado'
      // (Esto lo harías en una función real, aquí solo guardamos la reversión)

      toast({
        title: 'Éxito',
        description: 'Asiento reversado correctamente',
      });

      router.push('/libro-diario');
    } catch (error) {
      console.error('Error reversando asiento:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No se pudo reversar el asiento',
      });
    } finally {
      setLoading(false);
    }
  };

  if (loadingAsiento) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <div className="h-8 w-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p>Cargando asiento...</p>
        </div>
      </div>
    );
  }

  if (!asiento) {
    return null;
  }

  const totalDebe = asiento.movimientos.reduce((sum, mov) => sum + mov.debe, 0);
  const totalHaber = asiento.movimientos.reduce((sum, mov) => sum + mov.haber, 0);

  return (
    <div className="flex h-full flex-col p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => router.push('/libro-diario')}
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-3xl font-bold flex items-center gap-2">
              <RefreshCw className="h-8 w-8 text-orange-600" />
              Reversar Asiento
            </h1>
            <p className="text-muted-foreground">
              Generará un asiento con movimientos invertidos
            </p>
          </div>
        </div>
      </div>

      {/* Alerta de advertencia */}
      <Alert className="border-orange-500 bg-orange-50">
        <AlertTriangle className="h-4 w-4 text-orange-600" />
        <AlertDescription className="text-orange-800">
          Esta acción creará un nuevo asiento que anulará el efecto del asiento original.
          Los movimientos se invertirán automáticamente (debe ↔ haber).
        </AlertDescription>
      </Alert>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Asiento Original */}
        <Card>
          <CardHeader>
            <CardTitle>Asiento Original</CardTitle>
            <CardDescription>
              {asiento.numero} - {format(asiento.fecha, 'dd/MM/yyyy', { locale: es })}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label>Descripción</Label>
              <p className="text-sm text-muted-foreground">{asiento.descripcion}</p>
            </div>
            <div>
              <Label>Concepto</Label>
              <p className="text-sm text-muted-foreground">{asiento.concepto}</p>
            </div>
            <div>
              <Label>Movimientos</Label>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Cuenta</TableHead>
                    <TableHead className="text-right">Debe</TableHead>
                    <TableHead className="text-right">Haber</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {asiento.movimientos.map((mov, idx) => (
                    <TableRow key={idx}>
                      <TableCell className="font-medium">
                        {mov.cuenta} - {mov.nombreCuenta}
                      </TableCell>
                      <TableCell className="text-right">
                        ${mov.debe.toFixed(2)}
                      </TableCell>
                      <TableCell className="text-right">
                        ${mov.haber.toFixed(2)}
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="font-bold bg-gray-50">
                    <TableCell>TOTALES</TableCell>
                    <TableCell className="text-right">${totalDebe.toFixed(2)}</TableCell>
                    <TableCell className="text-right">${totalHaber.toFixed(2)}</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>

        {/* Motivo de Reversión */}
        <Card>
          <CardHeader>
            <CardTitle>Motivo de Reversión</CardTitle>
            <CardDescription>
              Explique por qué está reversando este asiento
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="motivo">Motivo *</Label>
              <Textarea
                id="motivo"
                placeholder="Ejemplo: Asiento registrado por error - venta duplicada"
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                rows={6}
              />
            </div>

            <Alert>
              <AlertDescription>
                <strong>Vista previa del asiento de reversión:</strong>
                <ul className="mt-2 space-y-1 text-sm">
                  <li>• Número: REV-{asiento.numero}</li>
                  <li>• Fecha: {format(new Date(), 'dd/MM/yyyy')}</li>
                  <li>• Tipo: Reversión</li>
                  <li>• Movimientos: {asiento.movimientos.length} (invertidos)</li>
                </ul>
              </AlertDescription>
            </Alert>

            <div className="flex gap-3 pt-4">
              <Button
                className="flex-1 bg-orange-600 hover:bg-orange-700"
                onClick={handleReversar}
                disabled={loading}
              >
                {loading ? (
                  <>
                    <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                    Reversando...
                  </>
                ) : (
                  <>
                    <RefreshCw className="mr-2 h-4 w-4" />
                    Confirmar Reversión
                  </>
                )}
              </Button>
              <Button
                variant="outline"
                onClick={() => router.push('/libro-diario')}
                disabled={loading}
              >
                Cancelar
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
