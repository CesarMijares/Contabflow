'use client';

import { useState } from 'react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardFooter,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Landmark,
  ArrowDownCircle,
  ArrowUpCircle,
  Plus,
  Send,
  MoreHorizontal,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useToast } from '@/hooks/use-toast';
import { DatePicker } from '../facturacion-fisica/date-picker';


const summaryStats = {
  saldoBancos: 51808.2,
  totalPorCobrar: 3800.0,
  totalPorPagar: 1650.0,
};

const initialCuentasPorCobrar = [
  {
    id: 'c_1',
    cliente: 'Tech Solutions Inc.',
    factura: 'F-001-001-000000123',
    vencimiento: '2026-02-15',
    monto: 1500.0,
    estado: 'Pendiente',
  },
  {
    id: 'c_2',
    cliente: 'Global Services Ltd.',
    factura: 'F-001-001-000000121',
    vencimiento: '2026-02-05',
    monto: 2300.0,
    estado: 'Vencido',
  },
  {
    id: 'c_3',
    cliente: 'Innovate Corp.',
    factura: 'F-001-001-000000122',
    vencimiento: '2026-01-10',
    monto: 850.5,
    estado: 'Cobrado',
  },
];

const initialCuentasPorPagar = [
  {
    id: 'p_1',
    proveedor: 'Office Supplies Co.',
    factura: 'FC-2026-001',
    vencimiento: '2026-01-20',
    monto: 450.0,
    estado: 'Pendiente',
  },
  {
    id: 'p_2',
    proveedor: 'Marketing Digital Pro',
    factura: 'INV-MKT-589',
    vencimiento: '2026-01-25',
    monto: 1200.0,
    estado: 'Pendiente',
  },
  {
    id: 'p_3',
    proveedor: 'Limpieza Total S.A.',
    factura: 'LT-332',
    vencimiento: '2025-12-28',
    monto: 300.0,
    estado: 'Pagado',
  },
];

const formatCurrency = (value: number) => {
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

const getStatusBadge = (estado: string) => {
    switch (estado) {
        case 'Pendiente':
            return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/50 dark:text-yellow-300';
        case 'Vencido':
            return 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300';
        case 'Cobrado':
        case 'Pagado':
            return 'bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-300';
        default:
            return 'bg-gray-100 text-gray-800';
    }
}


export default function TesoreriaPage() {
  const { toast } = useToast();
  const [cuentasPorCobrar, setCuentasPorCobrar] = useState(initialCuentasPorCobrar);
  const [cuentasPorPagar, setCuentasPorPagar] = useState(initialCuentasPorPagar);

  const [isCobroDialogOpen, setIsCobroDialogOpen] = useState(false);
  const [isPagoDialogOpen, setIsPagoDialogOpen] = useState(false);
  const [selectedAccount, setSelectedAccount] = useState<any | null>(null);
  const [paymentAmount, setPaymentAmount] = useState(0);

  const handleOpenDialog = (account: any, type: 'cobro' | 'pago') => {
    setSelectedAccount(account);
    setPaymentAmount(account.monto);
    if (type === 'cobro') {
      setIsCobroDialogOpen(true);
    } else {
      setIsPagoDialogOpen(true);
    }
  };

  const handleRegisterPayment = () => {
    if (!selectedAccount) return;
    
    // Simulate backend call and state update
    if (selectedAccount.cliente) { // It's a "cuenta por cobrar"
      setCuentasPorCobrar(cuentasPorCobrar.map(c => 
        c.id === selectedAccount.id ? { ...c, estado: 'Cobrado' } : c
      ));
    } else { // It's a "cuenta por pagar"
      setCuentasPorPagar(cuentasPorPagar.map(p => 
        p.id === selectedAccount.id ? { ...p, estado: 'Pagado' } : p
      ));
    }

    toast({
      title: 'Transacción Registrada',
      description: `El ${selectedAccount.cliente ? 'cobro' : 'pago'} de ${formatCurrency(paymentAmount)} ha sido registrado. El asiento contable se generó automáticamente.`,
    });

    setIsCobroDialogOpen(false);
    setIsPagoDialogOpen(false);
    setSelectedAccount(null);
  };
  

  return (
    <>
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Tesorería
            </h1>
            <p className="text-sm text-muted-foreground">
              Gestiona el flujo de efectivo de tu negocio.
            </p>
          </div>
        </div>
      </header>
      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-7xl space-y-8">
            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
                <Card>
                    <CardHeader className='pb-2'>
                        <CardDescription className="flex items-center gap-2"><Landmark className="h-4 w-4"/> Saldo Total en Bancos</CardDescription>
                        <CardTitle className="text-3xl text-blue-600">{formatCurrency(summaryStats.saldoBancos)}</CardTitle>
                    </CardHeader>
                </Card>
                 <Card>
                    <CardHeader className='pb-2'>
                        <CardDescription className="flex items-center gap-2"><ArrowDownCircle className="h-4 w-4 text-green-600"/> Total por Cobrar</CardDescription>
                        <CardTitle className="text-3xl text-green-600">{formatCurrency(cuentasPorCobrar.filter(c => c.estado !== 'Cobrado').reduce((sum, c) => sum + c.monto, 0))}</CardTitle>
                    </CardHeader>
                </Card>
                 <Card>
                    <CardHeader className='pb-2'>
                        <CardDescription className="flex items-center gap-2"><ArrowUpCircle className="h-4 w-4 text-red-600"/> Total por Pagar</CardDescription>
                        <CardTitle className="text-3xl text-red-600">{formatCurrency(cuentasPorPagar.filter(p => p.estado !== 'Pagado').reduce((sum, p) => sum + p.monto, 0))}</CardTitle>
                    </CardHeader>
                </Card>
            </div>
          
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
                <Card>
                    <CardHeader>
                        <CardTitle>Cuentas por Cobrar</CardTitle>
                        <CardDescription>Facturas pendientes de cobro a tus clientes.</CardDescription>
                    </CardHeader>
                    <CardContent>
                         <div className="overflow-x-auto rounded-md border">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Cliente</TableHead>
                                        <TableHead>Vencimiento</TableHead>
                                        <TableHead className="text-right">Monto</TableHead>
                                        <TableHead>Estado</TableHead>
                                        <TableHead className="w-10"></TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {cuentasPorCobrar.map((cuenta) => (
                                        <TableRow key={cuenta.id}>
                                            <TableCell className="font-medium">{cuenta.cliente}</TableCell>
                                            <TableCell>{cuenta.vencimiento}</TableCell>
                                            <TableCell className="text-right font-mono">{formatCurrency(cuenta.monto)}</TableCell>
                                            <TableCell>
                                                <Badge variant="outline" className={cn("border-transparent", getStatusBadge(cuenta.estado))}>
                                                    {cuenta.estado}
                                                </Badge>
                                            </TableCell>
                                            <TableCell>
                                                <DropdownMenu>
                                                    <DropdownMenuTrigger asChild>
                                                        <Button variant="ghost" size="icon" className='h-8 w-8' disabled={cuenta.estado === 'Cobrado'}>
                                                            <MoreHorizontal className="h-4 w-4" />
                                                        </Button>
                                                    </DropdownMenuTrigger>
                                                    <DropdownMenuContent>
                                                        <DropdownMenuItem onClick={() => handleOpenDialog(cuenta, 'cobro')}>
                                                            <Send className="mr-2 h-4 w-4" />
                                                            Registrar Cobro
                                                        </DropdownMenuItem>
                                                    </DropdownMenuContent>
                                                </DropdownMenu>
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
                        <CardTitle>Cuentas por Pagar</CardTitle>
                        <CardDescription>Facturas pendientes de pago a proveedores.</CardDescription>
                    </CardHeader>
                    <CardContent>
                         <div className="overflow-x-auto rounded-md border">
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Proveedor</TableHead>
                                        <TableHead>Vencimiento</TableHead>
                                        <TableHead className="text-right">Monto</TableHead>
                                        <TableHead>Estado</TableHead>
                                        <TableHead className="w-10"></TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {cuentasPorPagar.map((cuenta) => (
                                        <TableRow key={cuenta.id}>
                                            <TableCell className="font-medium">{cuenta.proveedor}</TableCell>
                                            <TableCell>{cuenta.vencimiento}</TableCell>
                                            <TableCell className="text-right font-mono">{formatCurrency(cuenta.monto)}</TableCell>
                                            <TableCell>
                                                <Badge variant="outline" className={cn("border-transparent", getStatusBadge(cuenta.estado))}>
                                                    {cuenta.estado}
                                                </Badge>
                                            </TableCell>
                                            <TableCell>
                                                 <DropdownMenu>
                                                    <DropdownMenuTrigger asChild>
                                                        <Button variant="ghost" size="icon" className='h-8 w-8' disabled={cuenta.estado === 'Pagado'}>
                                                            <MoreHorizontal className="h-4 w-4" />
                                                        </Button>
                                                    </DropdownMenuTrigger>
                                                    <DropdownMenuContent>
                                                        <DropdownMenuItem onClick={() => handleOpenDialog(cuenta, 'pago')}>
                                                            <Send className="mr-2 h-4 w-4" />
                                                            Registrar Pago
                                                        </DropdownMenuItem>
                                                    </DropdownMenuContent>
                                                </DropdownMenu>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                         </div>
                    </CardContent>
                </Card>
            </div>
        </div>
      </main>
    </div>

    {/* Dialog for Cobro */}
    <Dialog open={isCobroDialogOpen} onOpenChange={setIsCobroDialogOpen}>
        <DialogContent>
            <DialogHeader>
                <DialogTitle>Registrar Cobro de Factura</DialogTitle>
                <DialogDescription>
                    Confirma el cobro de la factura a {selectedAccount?.cliente}. El asiento contable se generará automáticamente.
                </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
                <div className="flex justify-between items-center bg-muted p-3 rounded-md">
                    <span className="text-muted-foreground">Factura</span>
                    <span className="font-mono">{selectedAccount?.factura}</span>
                </div>
                 <div className="space-y-2">
                    <Label htmlFor="cobro-monto">Monto a Cobrar</Label>
                    <Input id="cobro-monto" type="number" value={paymentAmount} onChange={e => setPaymentAmount(parseFloat(e.target.value))} />
                 </div>
                 <div className="space-y-2">
                    <Label>Fecha de Cobro</Label>
                    <DatePicker />
                 </div>
            </div>
            <DialogFooter>
                <Button variant="outline" onClick={() => setIsCobroDialogOpen(false)}>Cancelar</Button>
                <Button onClick={handleRegisterPayment}>Confirmar Cobro</Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>

    {/* Dialog for Pago */}
    <Dialog open={isPagoDialogOpen} onOpenChange={setIsPagoDialogOpen}>
        <DialogContent>
            <DialogHeader>
                <DialogTitle>Registrar Pago a Proveedor</DialogTitle>
                <DialogDescription>
                    Confirma el pago de la factura a {selectedAccount?.proveedor}. El asiento contable se generará automáticamente.
                </DialogDescription>
            </DialogHeader>
             <div className="space-y-4 py-4">
                <div className="flex justify-between items-center bg-muted p-3 rounded-md">
                    <span className="text-muted-foreground">Factura Prov.</span>
                    <span className="font-mono">{selectedAccount?.factura}</span>
                </div>
                 <div className="space-y-2">
                    <Label htmlFor="pago-monto">Monto a Pagar</Label>
                    <Input id="pago-monto" type="number" value={paymentAmount} onChange={e => setPaymentAmount(parseFloat(e.target.value))} />
                 </div>
                 <div className="space-y-2">
                    <Label>Fecha de Pago</Label>
                    <DatePicker />
                 </div>
            </div>
            <DialogFooter>
                <Button variant="outline" onClick={() => setIsPagoDialogOpen(false)}>Cancelar</Button>
                <Button onClick={handleRegisterPayment}>Confirmar Pago</Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>

    </>
  );
}
