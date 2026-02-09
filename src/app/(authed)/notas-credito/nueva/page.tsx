'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  AlertCircle,
  ArrowLeft,
  Plus,
  Trash2,
  Save,
  FileText,
  Calculator,
} from 'lucide-react';
import { collection, addDoc, getDocs, query, where, serverTimestamp } from 'firebase/firestore';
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

  useEffect(() => {
    if (userProfile?.activeCompanyId) {
      loadClientes();
    }
  }, [userProfile]);

  const loadClientes = async () => {
    if (!userProfile?.activeCompanyId) return;

    try {
      const q = query(
        collection(db, 'clientes'),
        where('companyId', '==', userProfile.activeCompanyId)
      );
      const snapshot = await getDocs(q);
      const clientesData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
      })) as Cliente[];

      setClientes(clientesData);
    } catch (error) {
      console.error('Error cargando clientes:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No se pudieron cargar los clientes',
      });
    }
  };

  const addItem = () => {
    const newItem: ItemNC = {
      id: Date.now().toString(),
      descripcion: '',
      cantidad: 1,
      precioUnitario: 0,
      descuento: 0,
      iva: 15,
      total: 0,
    };
    setItems([...items, newItem]);
  };

  const removeItem = (id: string) => {
    if (items.length > 1) {
      setItems(items.filter(item => item.id !== id));
    }
  };

  const updateItem = (id: string, field: keyof ItemNC, value: any) => {
    setItems(items.map(item => {
      if (item.id === id) {
        const updatedItem = { ...item, [field]: value };
        const subtotal = updatedItem.cantidad * updatedItem.precioUnitario;
        const descuento = (subtotal * updatedItem.descuento) / 100;
        const baseImponible = subtotal - descuento;
        const ivaAmount = (baseImponible * updatedItem.iva) / 100;
        updatedItem.total = baseImponible + ivaAmount;
        return updatedItem;
      }
      return item;
    }));
  };

  const calcularTotales = () => {
    const subtotal = items.reduce((sum, item) => {
      return sum + (item.cantidad * item.precioUnitario);
    }, 0);

    const descuentoTotal = items.reduce((sum, item) => {
      const itemSubtotal = item.cantidad * item.precioUnitario;
      return sum + (itemSubtotal * item.descuento / 100);
    }, 0);

    const baseImponible = subtotal - descuentoTotal;

    const ivaTotal = items.reduce((sum, item) => {
      const itemSubtotal = item.cantidad * item.precioUnitario;
      const itemDescuento = itemSubtotal * item.descuento / 100;
      const itemBase = itemSubtotal - itemDescuento;
      return sum + (itemBase * item.iva / 100);
    }, 0);

    const total = baseImponible + ivaTotal;

    return {
      subtotal,
      descuentoTotal,
      baseImponible,
      ivaTotal,
      total,
    };
  };

  const totales = calcularTotales();

  const generarNumeroNC = async () => {
    if (!userProfile?.activeCompanyId) return 'NC-2026-001';

    try {
      const q = query(
        collection(db, 'notasCredito'),
        where('companyId', '==', userProfile.activeCompanyId)
      );
      const snapshot = await getDocs(q);
      const count = snapshot.size + 1;
      return `NC-${new Date().getFullYear()}-${count.toString().padStart(3, '0')}`;
    } catch (error) {
      return `NC-${new Date().getFullYear()}-001`;
    }
  };

  const generarAsientoContable = async (notaCreditoId: string, numero: string) => {
    if (!userProfile?.activeCompanyId || !user) return null;

    try {
      const cliente = clientes.find(c => c.id === clienteSeleccionado);
      
      const asiento = {
        numero: `AS-NC-${numero}`,
        fecha: new Date(fecha),
        tipo: 'nota_credito',
        descripcion: `Nota de Crédito ${numero} - ${cliente?.nombre || 'Cliente'}`,
        concepto,
        notaCreditoId,
        companyId: userProfile.activeCompanyId,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        estado: 'registrado',
        movimientos: [
          {
            cuenta: '4105',
            nombreCuenta: 'Devoluciones en Ventas',
            debe: totales.baseImponible,
            haber: 0,
            descripcion: `NC ${numero} - Devolución`,
          },
          {
            cuenta: '2408',
            nombreCuenta: 'IVA por Pagar',
            debe: totales.ivaTotal,
            haber: 0,
            descripcion: `NC ${numero} - IVA`,
          },
          {
            cuenta: '1305',
            nombreCuenta: 'Cuentas por Cobrar - Clientes',
            debe: 0,
            haber: totales.total,
            descripcion: `NC ${numero} - ${cliente?.nombre || 'Cliente'}`,
          },
        ],
      };

      const asientoRef = await addDoc(collection(db, 'asientos'), asiento);
      return asientoRef.id;
    } catch (error) {
      console.error('Error generando asiento:', error);
      return null;
    }
  };

  const handleSubmit = async (estado: 'borrador' | 'emitida') => {
    if (!clienteSeleccionado) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Debe seleccionar un cliente',
      });
      return;
    }

    if (!motivo) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Debe seleccionar un motivo',
      });
      return;
    }

    if (!concepto.trim()) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Debe ingresar un concepto',
      });
      return;
    }

    if (items.some(item => !item.descripcion.trim())) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Todos los items deben tener una descripción',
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
      const numero = await generarNumeroNC();
      const cliente = clientes.find(c => c.id === clienteSeleccionado);

      const notaCredito = {
        numero,
        fecha: new Date(fecha),
        clienteId: clienteSeleccionado,
        clienteNombre: cliente?.nombre || '',
        clienteIdentificacion: cliente?.identificacion || '',
        facturaRelacionada: facturaRelacionada || null,
        concepto,
        motivo,
        items: items.map(item => ({
          descripcion: item.descripcion,
          cantidad: item.cantidad,
          precioUnitario: item.precioUnitario,
          descuento: item.descuento,
          iva: item.iva,
          total: item.total,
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
      };

      const docRef = await addDoc(collection(db, 'notasCredito'), notaCredito);

      if (estado === 'emitida') {
        await generarAsientoContable(docRef.id, numero);
      }

      toast({
        title: 'Éxito',
        description: `Nota de crédito ${estado === 'borrador' ? 'guardada como borrador' : 'emitida'} correctamente`,
      });

      router.push('/notas-credito');
    } catch (error) {
      console.error('Error guardando nota de crédito:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No se pudo guardar la nota de crédito',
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
            <AlertCircle className="h-12 w-12 text-yellow-500 mx-auto mb-4" />
            <CardTitle className="text-center">No hay empresa activa</CardTitle>
            <CardDescription className="text-center">
              Selecciona una empresa para crear notas de crédito
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => router.push('/notas-credito')}
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-3xl font-bold">Nueva Nota de Crédito</h1>
            <p className="text-muted-foreground">
              Complete los datos de la nota de crédito
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-6">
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
                  <Label htmlFor="fecha">Fecha</Label>
                  <Input
                    id="fecha"
                    type="date"
                    value={fecha}
                    onChange={(e) => setFecha(e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="cliente">Cliente *</Label>
                  <Select
                    value={clienteSeleccionado}
                    onValueChange={setClienteSeleccionado}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Seleccione un cliente" />
                    </SelectTrigger>
                    <SelectContent>
                      {clientes.map((cliente) => (
                        <SelectItem key={cliente.id} value={cliente.id}>
                          {cliente.nombre} - {cliente.identificacion}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="motivo">Motivo *</Label>
                  <Select value={motivo} onValueChange={setMotivo}>
                    <SelectTrigger>
                      <SelectValue placeholder="Seleccione un motivo" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="devolucion">Devolución de Productos</SelectItem>
                      <SelectItem value="descuento">Descuento o Rebaja</SelectItem>
                      <SelectItem value="anulacion">Anulación de Factura</SelectItem>
                      <SelectItem value="error_facturacion">Error en Facturación</SelectItem>
                      <SelectItem value="otro">Otro</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="factura">Factura Relacionada (Opcional)</Label>
                  <Input
                    id="factura"
                    placeholder="Ej: FAC-2026-001"
                    value={facturaRelacionada}
                    onChange={(e) => setFacturaRelacionada(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="concepto">Concepto *</Label>
                <Input
                  id="concepto"
                  placeholder="Descripción breve del motivo de la nota"
                  value={concepto}
                  onChange={(e) => setConcepto(e.target.value)}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <Calculator className="h-5 w-5" />
                  Detalle de Items
                </CardTitle>
                <Button onClick={addItem} size="sm">
                  <Plus className="h-4 w-4 mr-2" />
                  Agregar Item
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[300px]">Descripción</TableHead>
                      <TableHead className="w-[100px]">Cantidad</TableHead>
                      <TableHead className="w-[120px]">Precio Unit.</TableHead>
                      <TableHead className="w-[100px]">Desc. %</TableHead>
                      <TableHead className="w-[100px]">IVA %</TableHead>
                      <TableHead className="w-[120px]">Total</TableHead>
                      <TableHead className="w-[50px]"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell>
                          <Input
                            placeholder="Descripción del producto/servicio"
                            value={item.descripcion}
                            onChange={(e) =>
                              updateItem(item.id, 'descripcion', e.target.value)
                            }
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            min="1"
                            value={item.cantidad}
                            onChange={(e) =>
                              updateItem(item.id, 'cantidad', parseFloat(e.target.value) || 0)
                            }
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
                            onChange={(e) =>
                              updateItem(item.id, 'descuento', parseFloat(e.target.value) || 0)
                            }
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            min="0"
                            max="100"
                            value={item.iva}
                            onChange={(e) =>
                              updateItem(item.id, 'iva', parseFloat(e.target.value) || 0)
                            }
                          />
                        </TableCell>
                        <TableCell className="font-semibold">
                          ${item.total.toFixed(2)}
                        </TableCell>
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
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Notas Adicionales</CardTitle>
            </CardHeader>
            <CardContent>
              <Textarea
                placeholder="Observaciones o información adicional (opcional)"
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                rows={4}
              />
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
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
                  <span className="font-medium text-red-600">
                    -${totales.descuentoTotal.toFixed(2)}
                  </span>
                </div>
                
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Base Imponible:</span>
                  <span className="font-medium">${totales.baseImponible.toFixed(2)}</span>
                </div>
                
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">IVA:</span>
                  <span className="font-medium">${totales.ivaTotal.toFixed(2)}</span>
                </div>
                
                <div className="border-t pt-3">
                  <div className="flex justify-between">
                    <span className="font-semibold text-lg">Total:</span>
                    <span className="font-bold text-2xl text-primary">
                      ${totales.total.toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-4 space-y-3">
                <Button
                  className="w-full bg-gradient-to-r from-blue-600 to-blue-700"
                  onClick={() => handleSubmit('emitida')}
                  disabled={loading}
                >
                  <Save className="mr-2 h-4 w-4" />
                  {loading ? 'Guardando...' : 'Emitir Nota de Crédito'}
                </Button>
                
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => handleSubmit('borrador')}
                  disabled={loading}
                >
                  <FileText className="mr-2 h-4 w-4" />
                  Guardar como Borrador
                </Button>
                
                <Button
                  variant="ghost"
                  className="w-full"
                  onClick={() => router.push('/notas-credito')}
                  disabled={loading}
                >
                  Cancelar
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}