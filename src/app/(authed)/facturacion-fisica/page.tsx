'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Plus,
  Trash2,
  Printer,
  FileCheck2,
  CreditCard,
  Banknote,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardFooter,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Label } from '@/components/ui/label';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Separator } from '@/components/ui/separator';
import { DatePicker } from './date-picker';
import { useToast } from '@/hooks/use-toast';
import { format } from 'date-fns';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { cn } from '@/lib/utils';
import { postJournalEntry } from '@/services/accounting-service';
import { useAuth } from '@/contexts/auth-context';


type Producto = {
  id: number;
  cantidad: number;
  descripcion: string;
  precioUnitario: number;
  precioTotal: number;
};

const formatCurrency = (value: number) => {
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

export default function FacturacionFisicaPage() {
  const router = useRouter();
  const { user, userProfile } = useAuth();
  const { toast } = useToast();

  // Form state
  const [date, setDate] = useState<Date | undefined>(new Date());
  const [clienteNombre, setClienteNombre] = useState('Consumidor Final');
  const [clienteId, setClienteId] = useState('9999999999999');
  const [clienteDireccion, setClienteDireccion] = useState('N/A');
  const [clienteTelefono, setClienteTelefono] = useState('');
  const [facturaNumero, setFacturaNumero] = useState('001-001-000000001');

  const [productos, setProductos] = useState<Producto[]>([
    { id: 1, cantidad: 1, descripcion: '', precioUnitario: 0, precioTotal: 0 },
  ]);
  
  const [paymentMethod, setPaymentMethod] = useState('efectivo');
  const [amountReceived, setAmountReceived] = useState(0);

  const handleProductoChange = (id: number, field: keyof Producto, value: string | number) => {
    setProductos(
      productos.map((p) => {
        if (p.id === id) {
          const updatedValue = typeof value === 'string' ? parseFloat(value) || 0 : value;
          const updatedProduct = { ...p, [field]: value };
          if (field === 'cantidad' || field === 'precioUnitario') {
            updatedProduct.precioTotal = updatedProduct.cantidad * updatedProduct.precioUnitario;
          }
          return updatedProduct;
        }
        return p;
      })
    );
  };
  

  const agregarProducto = () => {
    setProductos([
      ...productos,
      { id: Date.now(), cantidad: 1, descripcion: '', precioUnitario: 0, precioTotal: 0 },
    ]);
  };

  const eliminarProducto = (id: number) => {
    setProductos(productos.filter((p) => p.id !== id));
  };
  
  const subtotal = productos.reduce((acc, p) => acc + p.precioTotal, 0);
  const iva = subtotal * 0.15;
  const total = subtotal + iva;

  const change = amountReceived - total;
  const isButtonDisabled = paymentMethod === 'efectivo' && amountReceived < total;


  const handleGenerarFactura = async () => {
    if (!date || !clienteNombre || !facturaNumero || total <= 0 || !userProfile?.activeCompanyId) {
        toast({
            variant: "destructive",
            title: "Datos incompletos",
            description: "Por favor, completa todos los campos de la factura y añade al menos un producto.",
        });
        return;
    }
    
    if (isButtonDisabled) {
        toast({
            variant: "destructive",
            title: "Monto insuficiente",
            description: "El monto recibido no puede ser menor al total de la factura.",
        });
        return;
    }

    const entry = {
      companyId: userProfile.activeCompanyId,
      date: format(date, 'yyyy-MM-dd'),
      description: `Venta según Factura Física #${facturaNumero} a ${clienteNombre}`,
      reference: {
        module: 'billing',
        operationId: facturaNumero
      },
      lines: [
            {
                accountId: '1102',
                accountCode: '1.1.02',
                accountName: 'Bancos',
                debe: total,
                haber: 0,
            },
            {
                accountId: '4101',
                accountCode: '4.1.01',
                accountName: 'Ventas',
                debe: 0,
                haber: subtotal,
            },
            {
                accountId: '2102',
                accountCode: '2.1.02',
                accountName: 'IVA por Pagar',
                debe: 0,
                haber: iva,
            }
      ]
    };
    
    try {
      const result = await postJournalEntry(entry);
      toast({
          title: "Factura Generada y Contabilizada",
          description: `Se ha creado el asiento contable ${result.entryId} en el libro diario.`,
      });
      router.push('/libro-diario');
    } catch (error: any) {
       toast({
        variant: "destructive",
        title: "Error al contabilizar",
        description: error.message || 'No se pudo generar el asiento contable.'
      });
    }
  };

  return (
    <div className="flex h-full flex-col bg-background">
        <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
            <div className="flex items-center gap-4">
            <SidebarTrigger className="md:hidden" />
            <div className="flex flex-col">
                <h1 className="font-headline text-2xl font-semibold text-foreground">
                Factura Física
                </h1>
                <p className="text-sm text-muted-foreground">
                Emite comprobantes de venta físicos.
                </p>
            </div>
            </div>
            <div className="flex items-center gap-2">
                 <Button variant="outline" className="rounded-[3px]">
                    <Printer className="mr-2 h-4 w-4" />
                    Imprimir
                </Button>
                <Button onClick={handleGenerarFactura} className="bg-[#1e61f0] hover:bg-[#1e61f0]/90 rounded-[3px]" disabled={isButtonDisabled}>
                    <FileCheck2 className="mr-2 h-4 w-4" />
                    Generar Factura
                </Button>
            </div>
        </header>

        <main className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-4xl space-y-6">
            <Card>
                <CardHeader>
                    <CardTitle>Datos de la Factura</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-6 md:grid-cols-2">
                    <div className="space-y-2">
                        <Label htmlFor="factura-numero">Nro. Factura</Label>
                        <Input id="factura-numero" value={facturaNumero} onChange={e => setFacturaNumero(e.target.value)} />
                    </div>
                    <div className="space-y-2">
                        <Label>Fecha de Emisión</Label>
                        <DatePicker />
                    </div>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>Datos del Cliente</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-6 md:grid-cols-2">
                    <div className="space-y-2">
                        <Label htmlFor="cliente-nombre">Nombre del Cliente</Label>
                        <Input id="cliente-nombre" value={clienteNombre} onChange={e => setClienteNombre(e.target.value)} />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="cliente-id">RUC / Cédula</Label>
                        <Input id="cliente-id" value={clienteId} onChange={e => setClienteId(e.target.value)} />
                    </div>
                     <div className="space-y-2">
                        <Label htmlFor="cliente-direccion">Dirección</Label>
                        <Input id="cliente-direccion" value={clienteDireccion} onChange={e => setClienteDireccion(e.target.value)} />
                    </div>
                     <div className="space-y-2">
                        <Label htmlFor="cliente-telefono">Teléfono</Label>
                        <Input id="cliente-telefono" value={clienteTelefono} onChange={e => setClienteTelefono(e.target.value)} />
                    </div>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>Detalle de Productos / Servicios</CardTitle>
                </CardHeader>
                <CardContent>
                     <div className="overflow-x-auto rounded-md border">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-[80px]">Cantidad</TableHead>
                                    <TableHead>Descripción</TableHead>
                                    <TableHead className="w-[150px] text-right">Precio Unit.</TableHead>
                                    <TableHead className="w-[150px] text-right">Precio Total</TableHead>
                                    <TableHead className="w-[50px]"></TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {productos.map(p => (
                                     <TableRow key={p.id}>
                                        <TableCell>
                                            <Input type="number" value={p.cantidad} onChange={(e) => handleProductoChange(p.id, 'cantidad', e.target.value)} className="h-8"/>
                                        </TableCell>
                                        <TableCell>
                                            <Input placeholder="Describe el producto o servicio" value={p.descripcion} onChange={(e) => handleProductoChange(p.id, 'descripcion', e.target.value)} className="h-8"/>
                                        </TableCell>
                                        <TableCell>
                                             <Input type="number" placeholder="0.00" value={p.precioUnitario || ''} onChange={(e) => handleProductoChange(p.id, 'precioUnitario', e.target.value)} className="h-8 text-right"/>
                                        </TableCell>
                                        <TableCell className="text-right font-medium">
                                            {formatCurrency(p.precioTotal)}
                                        </TableCell>
                                        <TableCell>
                                            <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => eliminarProducto(p.id)}>
                                                <Trash2 className="h-4 w-4"/>
                                            </Button>
                                        </TableCell>
                                     </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                    <Button variant="link" className="mt-2 p-0" onClick={agregarProducto}>
                        <Plus className="mr-2 h-4 w-4"/>Añadir línea
                    </Button>
                </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Forma de Pago</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-6 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="payment-method">Método de Pago</Label>
                  <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                    <SelectTrigger id="payment-method">
                      <SelectValue placeholder="Seleccionar método" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="efectivo">Efectivo</SelectItem>
                      <SelectItem value="tarjeta">Tarjeta de Crédito/Débito</SelectItem>
                      <SelectItem value="transferencia">Transferencia Bancaria</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {paymentMethod === 'efectivo' && (
                  <div className="space-y-2">
                    <Label htmlFor="amount-received">Monto Recibido</Label>
                    <Input
                      id="amount-received"
                      type="number"
                      placeholder="0.00"
                      value={amountReceived || ''}
                      onChange={(e) => setAmountReceived(parseFloat(e.target.value) || 0)}
                    />
                  </div>
                )}
              </CardContent>
              {paymentMethod === 'efectivo' && change > 0 && (
                <CardFooter>
                  <Alert variant="default" className="w-full border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300">
                    <Banknote className="h-4 w-4 text-blue-600" />
                    <AlertTitle className="font-semibold">Cambio a devolver</AlertTitle>
                    <AlertDescription className="font-bold text-lg">
                      {formatCurrency(change)}
                    </AlertDescription>
                  </Alert>
                </CardFooter>
              )}
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>Totales</CardTitle>
                </CardHeader>
                <CardContent>
                    <div className="mx-auto max-w-xs space-y-3">
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Subtotal:</span>
                            <span className="font-medium">{formatCurrency(subtotal)}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">IVA (15%):</span>
                            <span className="font-medium">{formatCurrency(iva)}</span>
                        </div>
                         <Separator />
                        <div className="flex justify-between font-bold text-lg">
                            <span>Total a Pagar:</span>
                            <span className="text-primary">{formatCurrency(total)}</span>
                        </div>
                    </div>
                </CardContent>
            </Card>
          </div>
        </main>
    </div>
  );
}