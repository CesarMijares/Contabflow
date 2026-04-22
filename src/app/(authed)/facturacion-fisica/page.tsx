'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Plus,
  Trash2,
  Printer,
  FileCheck2,
  Banknote,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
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
import { postJournalEntry } from '@/services/accounting-service';
import { useAuth } from '@/contexts/auth-context';
import { db } from '@/lib/firebase';
import { createAuditRecordClient } from '@/lib/audit-client';
import {
  addDoc,
  collection,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
} from 'firebase/firestore';

type Cliente = {
  id: string;
  nombre: string;
  ruc: string;
  telefono?: string;
  direccion?: string;
};

type ProductoCatalogo = {
  id: string;
  codigo_principal: string;
  nombre: string;
  precio_unitario: number;
};

type Cuenta = {
  id: string;
  code: string;
  name: string;
  type: string;
  isActive: boolean;
  acceptsEntries?: boolean;
};

type ProductoFactura = {
  id: string;
  productoId: string;
  cantidad: number;
  descripcion: string;
  precioUnitario: number;
  precioTotal: number;
};

const PAYMENT_METHODS = [
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'tarjeta', label: 'Tarjeta de Crédito/Débito' },
  { value: 'transferencia', label: 'Transferencia Bancaria' },
] as const;

const CONSUMIDOR_FINAL_ID = '__consumidor_final__';

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);

const createEmptyLine = (): ProductoFactura => ({
  id: crypto.randomUUID(),
  productoId: '',
  cantidad: 1,
  descripcion: '',
  precioUnitario: 0,
  precioTotal: 0,
});

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const pickAccount = (
  accounts: Cuenta[],
  matcher: (account: Cuenta) => boolean,
  fallbackType?: string
) => {
  const activeAccounts = accounts.filter(
    (account) => account.isActive && account.acceptsEntries !== false
  );

  const directMatch = activeAccounts.find(matcher);
  if (directMatch) {
    return directMatch;
  }

  if (!fallbackType) {
    return null;
  }

  return activeAccounts.find((account) => account.type === fallbackType) ?? null;
};

export default function FacturacionFisicaPage() {
  const router = useRouter();
  const { userProfile, user } = useAuth();
  const { toast } = useToast();
  const companyId = userProfile?.activeCompanyId;

  const [isLoadingData, setIsLoadingData] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [date, setDate] = useState<Date | undefined>(new Date());
  const [clienteSeleccionado, setClienteSeleccionado] = useState('');
  const [facturaNumero, setFacturaNumero] = useState('');
  const [productosCatalogo, setProductosCatalogo] = useState<ProductoCatalogo[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [cuentas, setCuentas] = useState<Cuenta[]>([]);
  const [productos, setProductos] = useState<ProductoFactura[]>([createEmptyLine()]);
  const [paymentMethod, setPaymentMethod] =
    useState<(typeof PAYMENT_METHODS)[number]['value']>('efectivo');
  const [amountReceived, setAmountReceived] = useState(0);

  const selectedClient = useMemo(() => {
    if (clienteSeleccionado === CONSUMIDOR_FINAL_ID) {
      return {
        id: CONSUMIDOR_FINAL_ID,
        nombre: 'Consumidor Final',
        ruc: '9999999999999',
        direccion: 'N/A',
        telefono: '',
      } as Cliente;
    }

    return clientes.find((cliente) => cliente.id === clienteSeleccionado) ?? null;
  }, [clienteSeleccionado, clientes]);

  const loadData = useCallback(async () => {
    if (!companyId) {
      setIsLoadingData(false);
      return;
    }

    setIsLoadingData(true);
    try {
      const [clientesSnap, productosSnap, cuentasSnap, facturasSnap] = await Promise.all([
        getDocs(query(collection(db, 'companies', companyId, 'clientes'), orderBy('nombre'))),
        getDocs(query(collection(db, 'companies', companyId, 'productos'), orderBy('nombre'))),
        getDocs(query(collection(db, 'companies', companyId, 'chart_of_accounts'), orderBy('code'))),
        getDocs(query(collection(db, 'companies', companyId, 'facturas'), orderBy('createdAt', 'desc'))),
      ]);

      setClientes(
        clientesSnap.docs.map((docSnap) => ({
          id: docSnap.id,
          nombre: docSnap.data().nombre ?? '',
          ruc: docSnap.data().ruc ?? '',
          telefono: docSnap.data().telefono ?? '',
          direccion: docSnap.data().direccion ?? '',
        }))
      );

      setProductosCatalogo(
        productosSnap.docs.map((docSnap) => ({
          id: docSnap.id,
          codigo_principal: docSnap.data().codigo_principal ?? '',
          nombre: docSnap.data().nombre ?? '',
          precio_unitario: Number(docSnap.data().precio_unitario ?? 0),
        }))
      );

      setCuentas(
        cuentasSnap.docs.map((docSnap) => ({
          id: docSnap.id,
          code: docSnap.data().code ?? docSnap.id,
          name: docSnap.data().name ?? '',
          type: docSnap.data().type ?? '',
          isActive: docSnap.data().isActive !== false,
          acceptsEntries: docSnap.data().acceptsEntries,
        }))
      );

      const nextSequence = String(facturasSnap.size + 1).padStart(9, '0');
      setFacturaNumero(`FIS-001-001-${nextSequence}`);
      setClienteSeleccionado(CONSUMIDOR_FINAL_ID);
    } catch (error) {
      console.error('Error cargando facturación física:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No se pudo cargar clientes, productos o cuentas contables.',
      });
    } finally {
      setIsLoadingData(false);
    }
  }, [companyId, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleProductoChange = (
    id: string,
    field: keyof ProductoFactura,
    value: string | number
  ) => {
    setProductos((current) =>
      current.map((item) => {
        if (item.id !== id) {
          return item;
        }

        const updated = { ...item, [field]: value } as ProductoFactura;

        if (field === 'productoId') {
          const product = productosCatalogo.find((producto) => producto.id === value);
          if (product) {
            updated.descripcion = `${product.codigo_principal} - ${product.nombre}`;
            updated.precioUnitario = Number(product.precio_unitario ?? 0);
          }
        }

        updated.precioTotal = updated.cantidad * updated.precioUnitario;
        return updated;
      })
    );
  };

  const agregarProducto = () => {
    setProductos((current) => [...current, createEmptyLine()]);
  };

  const eliminarProducto = (id: string) => {
    setProductos((current) => (current.length > 1 ? current.filter((item) => item.id !== id) : current));
  };

  const subtotal = useMemo(
    () => productos.reduce((acc, producto) => acc + producto.precioTotal, 0),
    [productos]
  );
  const iva = subtotal * 0.15;
  const total = subtotal + iva;
  const change = amountReceived - total;
  const isButtonDisabled = paymentMethod === 'efectivo' && amountReceived < total;

  const handleGenerarFactura = async () => {
    const validProducts = productos.filter(
      (producto) =>
        producto.descripcion.trim() &&
        producto.cantidad > 0 &&
        producto.precioUnitario >= 0
    );

    if (!date || !selectedClient || !facturaNumero || total <= 0 || !companyId) {
      toast({
        variant: 'destructive',
        title: 'Datos incompletos',
        description:
          'Completa la factura, selecciona un cliente y añade al menos un producto válido.',
      });
      return;
    }

    if (validProducts.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Detalle vacío',
        description: 'Debes registrar al menos una línea válida en la factura.',
      });
      return;
    }

    if (isButtonDisabled) {
      toast({
        variant: 'destructive',
        title: 'Monto insuficiente',
        description: 'El monto recibido no puede ser menor al total de la factura.',
      });
      return;
    }

    const cashAccount = pickAccount(
      cuentas,
      (account) => {
        const name = normalize(account.name);
        return name.includes('efectivo') || name.includes('caja');
      },
      'ASSET'
    );

    const bankAccount = pickAccount(
      cuentas,
      (account) => normalize(account.name).includes('banco'),
      'ASSET'
    );

    const revenueAccount = pickAccount(
      cuentas,
      (account) => {
        const name = normalize(account.name);
        return name.includes('venta') || name.includes('ingreso');
      },
      'INCOME'
    );

    const ivaAccount = pickAccount(
      cuentas,
      (account) => {
        const name = normalize(account.name);
        return name.includes('iva') && name.includes('pagar');
      },
      'LIABILITY'
    );

    const debitAccount = paymentMethod === 'efectivo' ? cashAccount : bankAccount;

    if (!debitAccount || !revenueAccount || !ivaAccount) {
      toast({
        variant: 'destructive',
        title: 'Plan de cuentas incompleto',
        description:
          'No se encontraron cuentas contables válidas para caja/bancos, ingresos o IVA por pagar.',
      });
      return;
    }

    setIsSubmitting(true);

    try {
      await addDoc(collection(db, 'companies', companyId, 'facturas'), {
        numero: facturaNumero,
        tipo: 'Fisica',
        clienteId: selectedClient.id === CONSUMIDOR_FINAL_ID ? null : selectedClient.id,
        clienteNombre: selectedClient.nombre,
        clienteIdentificacion: selectedClient.ruc,
        clienteDireccion: selectedClient.direccion ?? '',
        fechaEmision: format(date, 'yyyy-MM-dd'),
        subtotal,
        descuentoTotal: 0,
        ivaTotal: iva,
        total,
        estado: 'Emitida',
        estadoPago: paymentMethod === 'efectivo' ? 'Pagada' : 'Pendiente',
        estadoSRI: 'No aplica',
        formaPago: paymentMethod,
        montoRecibido: paymentMethod === 'efectivo' ? amountReceived : null,
        cambio: paymentMethod === 'efectivo' ? change : null,
        items: validProducts.map((producto) => ({
          productoId: producto.productoId || null,
          descripcion: producto.descripcion.trim(),
          cantidad: producto.cantidad,
          precioUnitario: producto.precioUnitario,
          total: producto.precioTotal,
        })),
        companyId,
        createdAt: serverTimestamp(),
      });

      await createAuditRecordClient({
        firestore: db,
        companyId,
        user: user!,
        profile: userProfile,
        action: 'CREAR',
        module: 'Facturación Física',
        description: `Registró la factura física ${facturaNumero} para ${selectedClient.nombre} por ${formatCurrency(total)}.`,
      });

      const entry = {
        companyId,
        date: format(date, 'yyyy-MM-dd'),
        description: `Venta según Factura Física #${facturaNumero} a ${selectedClient.nombre}`,
        reference: {
          module: 'billing_physical',
          operationId: facturaNumero,
        },
        lines: [
          {
            accountId: debitAccount.id,
            accountCode: debitAccount.code,
            accountName: debitAccount.name,
            debe: total,
            haber: 0,
          },
          {
            accountId: revenueAccount.id,
            accountCode: revenueAccount.code,
            accountName: revenueAccount.name,
            debe: 0,
            haber: subtotal,
          },
          {
            accountId: ivaAccount.id,
            accountCode: ivaAccount.code,
            accountName: ivaAccount.name,
            debe: 0,
            haber: iva,
          },
        ],
      };

      const result = await postJournalEntry(entry);
      toast({
        title: 'Factura generada y contabilizada',
        description: `Se registró el asiento contable ${result.entryId} en el libro diario.`,
      });
      router.push('/libro-diario');
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al contabilizar',
        description: error.message || 'No se pudo generar el asiento contable.',
      });
    } finally {
      setIsSubmitting(false);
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
              Registra ventas físicas con clientes, productos y cuentas reales.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" className="rounded-[3px]" disabled>
            <Printer className="mr-2 h-4 w-4" />
            Imprimir
          </Button>
          <Button
            onClick={handleGenerarFactura}
            className="rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90"
            disabled={isButtonDisabled || isLoadingData || isSubmitting}
          >
            {isSubmitting ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <FileCheck2 className="mr-2 h-4 w-4" />
            )}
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
                <Input
                  id="factura-numero"
                  value={facturaNumero}
                  onChange={(e) => setFacturaNumero(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Fecha de Emisión</Label>
                <DatePicker date={date} onDateChange={setDate} />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Datos del Cliente</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-6 md:grid-cols-2">
              <div className="space-y-2">
                <Label>Cliente</Label>
                <Select value={clienteSeleccionado} onValueChange={setClienteSeleccionado}>
                  <SelectTrigger>
                    <SelectValue placeholder="Seleccionar cliente" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={CONSUMIDOR_FINAL_ID}>Consumidor Final</SelectItem>
                    {clientes.map((cliente) => (
                      <SelectItem key={cliente.id} value={cliente.id}>
                        {cliente.nombre} ({cliente.ruc || 'Sin identificación'})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>RUC / Cédula</Label>
                <Input value={selectedClient?.ruc ?? ''} readOnly />
              </div>
              <div className="space-y-2">
                <Label>Dirección</Label>
                <Input value={selectedClient?.direccion ?? ''} readOnly />
              </div>
              <div className="space-y-2">
                <Label>Teléfono</Label>
                <Input value={selectedClient?.telefono ?? ''} readOnly />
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
                      <TableHead className="w-[220px]">Producto</TableHead>
                      <TableHead className="w-[80px]">Cantidad</TableHead>
                      <TableHead>Descripción</TableHead>
                      <TableHead className="w-[150px] text-right">Precio Unit.</TableHead>
                      <TableHead className="w-[150px] text-right">Precio Total</TableHead>
                      <TableHead className="w-[50px]"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {productos.map((producto) => (
                      <TableRow key={producto.id}>
                        <TableCell>
                          <Select
                            value={producto.productoId}
                            onValueChange={(value) =>
                              handleProductoChange(producto.id, 'productoId', value)
                            }
                          >
                            <SelectTrigger className="h-8">
                              <SelectValue placeholder="Seleccionar producto" />
                            </SelectTrigger>
                            <SelectContent>
                              {productosCatalogo.map((catalogo) => (
                                <SelectItem key={catalogo.id} value={catalogo.id}>
                                  {catalogo.codigo_principal} - {catalogo.nombre}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            min="1"
                            value={producto.cantidad}
                            onChange={(e) =>
                              handleProductoChange(producto.id, 'cantidad', Number(e.target.value) || 0)
                            }
                            className="h-8"
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            placeholder="Describe el producto o servicio"
                            value={producto.descripcion}
                            onChange={(e) =>
                              handleProductoChange(producto.id, 'descripcion', e.target.value)
                            }
                            className="h-8"
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            placeholder="0.00"
                            value={producto.precioUnitario || ''}
                            onChange={(e) =>
                              handleProductoChange(
                                producto.id,
                                'precioUnitario',
                                Number(e.target.value) || 0
                              )
                            }
                            className="h-8 text-right"
                          />
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          {formatCurrency(producto.precioTotal)}
                        </TableCell>
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive"
                            onClick={() => eliminarProducto(producto.id)}
                            disabled={productos.length === 1}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <Button variant="link" className="mt-2 p-0" onClick={agregarProducto}>
                <Plus className="mr-2 h-4 w-4" />
                Añadir línea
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
                <Select value={paymentMethod} onValueChange={(value) => setPaymentMethod(value as typeof paymentMethod)}>
                  <SelectTrigger id="payment-method">
                    <SelectValue placeholder="Seleccionar método" />
                  </SelectTrigger>
                  <SelectContent>
                    {PAYMENT_METHODS.map((method) => (
                      <SelectItem key={method.value} value={method.value}>
                        {method.label}
                      </SelectItem>
                    ))}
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
                    onChange={(e) => setAmountReceived(Number.parseFloat(e.target.value) || 0)}
                  />
                </div>
              )}
            </CardContent>
            {paymentMethod === 'efectivo' && change > 0 && (
              <CardFooter>
                <Alert className="w-full border-blue-200 bg-blue-50 text-blue-800">
                  <Banknote className="h-4 w-4 text-blue-600" />
                  <AlertTitle className="font-semibold">Cambio a devolver</AlertTitle>
                  <AlertDescription className="text-lg font-bold">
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
                <div className="flex justify-between text-lg font-bold">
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
