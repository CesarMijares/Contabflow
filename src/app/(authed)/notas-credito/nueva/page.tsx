'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AlertCircle, ArrowLeft, Plus, Trash2, Save, FileText, Calculator } from 'lucide-react';
import { collection, addDoc, getDocs, query, serverTimestamp } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useToast } from '@/hooks/use-toast';
import { format } from 'date-fns';

interface Cliente {
  id: string;
  nombre: string;
  identificacion: string;
}

interface ItemNC {
  id: string;
  descripcion: string;
  cantidad: number;
  precioUnitario: number;
  descuento: number;
  iva: number;
  total: number;
}

export default function NuevaNotaCreditoPage() {
  const router = useRouter();
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [clienteSeleccionado, setClienteSeleccionado] = useState('');
  const [fecha, setFecha] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [motivo, setMotivo] = useState<string>('');
  const [concepto, setConcepto] = useState('');
  const [facturaRelacionada, setFacturaRelacionada] = useState('');
  const [notas, setNotas] = useState('');
  const [items, setItems] = useState<ItemNC[]>([
    {
      id: '1',
      descripcion: '',
      cantidad: 1,
      precioUnitario: 0,
      descuento: 0,
      iva: 15,
      total: 0,
    },
  ]);

  const loadClientes = useCallback(async () => {
    if (!userProfile?.activeCompanyId) return;
    try {
      const clientesRef = collection(db, 'companies', userProfile.activeCompanyId, 'clientes');
      const snapshot = await getDocs(query(clientesRef));
      const clientesData = snapshot.docs.map((item) => ({ id: item.id, ...item.data() })) as Cliente[];
      setClientes(clientesData);
    } catch (error) {
      console.error('Error cargando clientes:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No se pudieron cargar los clientes',
      });
    }
  }, [toast, userProfile?.activeCompanyId]);

  useEffect(() => {
    if (userProfile?.activeCompanyId) {
      loadClientes();
    }
  }, [loadClientes, userProfile?.activeCompanyId]);

  const addItem = () => {
    setItems([
      ...items,
      {
        id: Date.now().toString(),
        descripcion: '',
        cantidad: 1,
        precioUnitario: 0,
        descuento: 0,
        iva: 15,
        total: 0,
      },
    ]);
  };

  const removeItem = (id: string) => {
    if (items.length > 1) setItems(items.filter((item) => item.id !== id));
  };

  const updateItem = (id: string, field: keyof ItemNC, value: any) => {
    setItems(
      items.map((item) => {
        if (item.id === id) {
          const updatedItem = { ...item, [field]: value };
          const subtotal = updatedItem.cantidad * updatedItem.precioUnitario;
          const descuento = (subtotal * updatedItem.descuento) / 100;
          const baseImponible = subtotal - descuento;
          updatedItem.total = baseImponible + (baseImponible * updatedItem.iva) / 100;
          return updatedItem;
        }
        return item;
      })
    );
  };

  const calcularTotales = () => {
    const subtotal = items.reduce((sum, item) => sum + item.cantidad * item.precioUnitario, 0);
    const descuentoTotal = items.reduce(
      (sum, item) => sum + (item.cantidad * item.precioUnitario * item.descuento) / 100,
      0
    );
    const baseImponible = subtotal - descuentoTotal;
    const ivaTotal = items.reduce((sum, item) => {
      const itemSubtotal = item.cantidad * item.precioUnitario;
      const itemDescuento = (itemSubtotal * item.descuento) / 100;
      return sum + ((itemSubtotal - itemDescuento) * item.iva) / 100;
    }, 0);
    return {
      subtotal,
      descuentoTotal,
      baseImponible,
      ivaTotal,
      total: baseImponible + ivaTotal,
    };
  };

  const totales = calcularTotales();

  const generarNumeroNC = async () => {
    if (!userProfile?.activeCompanyId) return 'NC-2026-001';
    try {
      const notasRef = collection(db, 'companies', userProfile.activeCompanyId, 'notasCredito');
      const snapshot = await getDocs(query(notasRef));
      return `NC-${new Date().getFullYear()}-${(snapshot.size + 1).toString().padStart(3, '0')}`;
    } catch {
      return `NC-${new Date().getFullYear()}-001`;
    }
  };

  const handleSubmit = async (estado: 'borrador' | 'emitida') => {
    if (!clienteSeleccionado || !motivo || !concepto.trim()) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Completa todos los campos requeridos',
      });
      return;
    }
    if (!userProfile?.activeCompanyId || !user) return;

    setLoading(true);
    try {
      const numero = await generarNumeroNC();
      const cliente = clientes.find((c) => c.id === clienteSeleccionado);
      await addDoc(collection(db, 'companies', userProfile.activeCompanyId, 'notasCredito'), {
        numero,
        fecha: new Date(fecha),
        clienteId: clienteSeleccionado,
        clienteNombre: cliente?.nombre || '',
        clienteIdentificacion: cliente?.identificacion || '',
        facturaRelacionada: facturaRelacionada || null,
        concepto,
        motivo,
        items: items.map((i) => ({
          descripcion: i.descripcion,
          cantidad: i.cantidad,
          precioUnitario: i.precioUnitario,
          descuento: i.descuento,
          iva: i.iva,
          total: i.total,
        })),
        subtotal: totales.subtotal,
        descuentoTotal: totales.descuentoTotal,
        baseImponible: totales.baseImponible,
        ivaTotal: totales.ivaTotal,
        total: totales.total,
        estado,
        notas,
        companyId: userProfile.activeCompanyId,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
      });

      toast({
        title: 'Éxito',
        description: `Nota de crédito ${estado === 'borrador' ? 'guardada' : 'emitida'} correctamente`,
      });
      router.push('/notas-credito');
    } catch (error) {
      console.error('Error guardando nota de crédito:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No se pudo guardar',
      });
    } finally {
      setLoading(false);
    }
  };

  if (!userProfile?.activeCompanyId) {
    return (
      <div className="flex h-full items-center justify-center">
        <Card className="w-96">
          <CardHeader>
            <AlertCircle className="mx-auto mb-4 h-12 w-12 text-yellow-500" />
            <CardTitle className="text-center">No hay empresa activa</CardTitle>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col space-y-6 p-6">
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={() => router.push('/notas-credito')}>
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div>
          <h1 className="text-3xl font-bold">Nueva Nota de Crédito</h1>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5" />
                Información General
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Fecha</Label>
                  <Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Cliente *</Label>
                  <Select value={clienteSeleccionado} onValueChange={setClienteSeleccionado}>
                    <SelectTrigger>
                      <SelectValue placeholder="Seleccione cliente" />
                    </SelectTrigger>
                    <SelectContent>
                      {clientes.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.nombre}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Motivo *</Label>
                  <Select value={motivo} onValueChange={setMotivo}>
                    <SelectTrigger>
                      <SelectValue placeholder="Seleccione motivo" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="devolucion">Devolución</SelectItem>
                      <SelectItem value="descuento">Descuento</SelectItem>
                      <SelectItem value="anulacion">Anulación</SelectItem>
                      <SelectItem value="error_facturacion">Error</SelectItem>
                      <SelectItem value="otro">Otro</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Factura Relacionada</Label>
                  <Input
                    placeholder="FAC-2026-001"
                    value={facturaRelacionada}
                    onChange={(e) => setFacturaRelacionada(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label>Concepto *</Label>
                <Input
                  placeholder="Descripción"
                  value={concepto}
                  onChange={(e) => setConcepto(e.target.value)}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex justify-between">
                <CardTitle className="flex items-center gap-2">
                  <Calculator className="h-5 w-5" />
                  Items
                </CardTitle>
                <Button onClick={addItem} size="sm">
                  <Plus className="mr-2 h-4 w-4" />
                  Agregar
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Descripción</TableHead>
                    <TableHead>Cant</TableHead>
                    <TableHead>Precio</TableHead>
                    <TableHead>Desc%</TableHead>
                    <TableHead>IVA%</TableHead>
                    <TableHead>Total</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        <Input
                          placeholder="Descripción"
                          value={item.descripcion}
                          onChange={(e) => updateItem(item.id, 'descripcion', e.target.value)}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="1"
                          value={item.cantidad}
                          onChange={(e) => updateItem(item.id, 'cantidad', parseFloat(e.target.value) || 0)}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={item.precioUnitario}
                          onChange={(e) =>
                            updateItem(item.id, 'precioUnitario', parseFloat(e.target.value) || 0)
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          max="100"
                          value={item.descuento}
                          onChange={(e) => updateItem(item.id, 'descuento', parseFloat(e.target.value) || 0)}
                        />
                      </TableCell>
                      <TableCell>
                        <Input
                          type="number"
                          min="0"
                          max="100"
                          value={item.iva}
                          onChange={(e) => updateItem(item.id, 'iva', parseFloat(e.target.value) || 0)}
                        />
                      </TableCell>
                      <TableCell className="font-semibold">${item.total.toFixed(2)}</TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => removeItem(item.id)}
                          disabled={items.length === 1}
                        >
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Notas</CardTitle>
            </CardHeader>
            <CardContent>
              <Textarea
                placeholder="Notas adicionales"
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                rows={4}
              />
            </CardContent>
          </Card>
        </div>

        <Card className="sticky top-6">
          <CardHeader>
            <CardTitle>Resumen</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-3">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Subtotal:</span>
                <span className="font-medium">${totales.subtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Descuento:</span>
                <span className="font-medium text-red-600">-${totales.descuentoTotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Base:</span>
                <span className="font-medium">${totales.baseImponible.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">IVA:</span>
                <span className="font-medium">${totales.ivaTotal.toFixed(2)}</span>
              </div>
              <div className="border-t pt-3">
                <div className="flex justify-between">
                  <span className="text-lg font-semibold">Total:</span>
                  <span className="text-2xl font-bold text-primary">${totales.total.toFixed(2)}</span>
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-4">
              <Button
                className="w-full bg-gradient-to-r from-blue-600 to-blue-700"
                onClick={() => handleSubmit('emitida')}
                disabled={loading}
              >
                <Save className="mr-2 h-4 w-4" />
                {loading ? 'Guardando...' : 'Emitir'}
              </Button>
              <Button
                variant="outline"
                className="w-full"
                onClick={() => handleSubmit('borrador')}
                disabled={loading}
              >
                <FileText className="mr-2 h-4 w-4" />
                Borrador
              </Button>
              <Button variant="ghost" className="w-full" onClick={() => router.push('/notas-credito')} disabled={loading}>
                Cancelar
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
