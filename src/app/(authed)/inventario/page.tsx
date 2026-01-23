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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Package, Save, Plus, Trash2, Calendar as CalendarIcon, ScanLine, Check, ChevronsUpDown } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { cn } from '@/lib/utils';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useProveedores } from '@/contexts/proveedores-context';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';

type ProductEntry = {
  id: number;
  barcode: string;
  description: string;
  quantity: number;
  costPrice: number;
  expirationDate?: Date;
};

export default function InventarioPage() {
  const { proveedores } = useProveedores();
  const [supplier, setSupplier] = useState('');
  const [openCombobox, setOpenCombobox] = useState(false);
  const [purchaseDate, setPurchaseDate] = useState<Date | undefined>(new Date());
  const [invoiceRef, setInvoiceRef] = useState('');
  const [productEntries, setProductEntries] = useState<ProductEntry[]>([
    { id: 1, barcode: '', description: '', quantity: 1, costPrice: 0 },
  ]);

  const handleProductChange = (id: number, field: keyof ProductEntry, value: any) => {
    setProductEntries(productEntries.map(p => 
      p.id === id ? { ...p, [field]: value } : p
    ));
  };

  const addProductEntry = () => {
    setProductEntries([...productEntries, {
      id: Date.now(),
      barcode: '',
      description: '',
      quantity: 1,
      costPrice: 0,
    }]);
  };

  const removeProductEntry = (id: number) => {
    setProductEntries(productEntries.filter(p => p.id !== id));
  };

  const formatCurrency = (value: number) => {
    return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const totalPurchase = productEntries.reduce((sum, p) => sum + (p.quantity * p.costPrice), 0);

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Compras de Inventario
            </h1>
            <p className="text-sm text-muted-foreground">
              Registra la entrada de mercadería de tus proveedores.
            </p>
          </div>
        </div>
        <Button className="rounded-[3px]">
          <Save className="mr-2 h-4 w-4" />
          Guardar Compra
        </Button>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-6xl space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Información de la Compra</CardTitle>
              <CardDescription>
                Datos generales de la factura de compra del proveedor.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-6 md:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="supplier">Proveedor</Label>
                <Popover open={openCombobox} onOpenChange={setOpenCombobox}>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      role="combobox"
                      aria-expanded={openCombobox}
                      className="w-full justify-between font-normal"
                    >
                      {supplier
                        ? proveedores.find((p) => p.nombre.toLowerCase() === supplier)?.nombre
                        : "Seleccionar proveedor..."}
                      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[--radix-popover-trigger-width] p-0">
                    <Command>
                      <CommandInput placeholder="Buscar proveedor..." />
                      <CommandList>
                        <CommandEmpty>No se encontró el proveedor.</CommandEmpty>
                        <CommandGroup>
                          {proveedores.map((p) => (
                            <CommandItem
                              key={p.id}
                              value={p.nombre.toLowerCase()}
                              onSelect={(currentValue) => {
                                setSupplier(currentValue === supplier ? "" : currentValue)
                                setOpenCombobox(false)
                              }}
                            >
                              <Check
                                className={cn(
                                  "mr-2 h-4 w-4",
                                  supplier === p.nombre.toLowerCase() ? "opacity-100" : "opacity-0"
                                )}
                              />
                              {p.nombre}
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              </div>
              <div className="space-y-2">
                <Label htmlFor="purchase-date">Fecha de Compra</Label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant={'outline'}
                      className={cn(
                        'w-full justify-start text-left font-normal',
                        !purchaseDate && 'text-muted-foreground'
                      )}
                    >
                      <CalendarIcon className="mr-2 h-4 w-4" />
                      {purchaseDate ? format(purchaseDate, 'PPP', { locale: es }) : <span>Elige una fecha</span>}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0">
                    <Calendar mode="single" selected={purchaseDate} onSelect={setPurchaseDate} initialFocus locale={es} />
                  </PopoverContent>
                </Popover>
              </div>
              <div className="space-y-2">
                <Label htmlFor="invoice-ref">Referencia Factura</Label>
                <Input id="invoice-ref" placeholder="Ej: FC-001-001-12345" value={invoiceRef} onChange={e => setInvoiceRef(e.target.value)} />
              </div>
            </CardContent>
          </Card>
          
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle>Detalle de Productos</CardTitle>
                  <CardDescription>Añade los productos que estás comprando.</CardDescription>
                </div>
                <Button variant="outline" onClick={addProductEntry} className="rounded-[3px]">
                  <Plus className="mr-2 h-4 w-4" />
                  Añadir Fila
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[180px]">Cód. de Barras</TableHead>
                      <TableHead>Descripción del Producto</TableHead>
                      <TableHead className="w-[120px]">Cantidad</TableHead>
                      <TableHead className="w-[150px]">Costo Unitario</TableHead>
                      <TableHead className="w-[180px]">Fecha Caducidad</TableHead>
                      <TableHead className="w-[150px] text-right">Subtotal</TableHead>
                      <TableHead className="w-[50px]"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {productEntries.map(p => (
                      <TableRow key={p.id}>
                        <TableCell>
                           <div className="relative">
                            <Input placeholder="Escanear o escribir" value={p.barcode} onChange={e => handleProductChange(p.id, 'barcode', e.target.value)} className="h-8 pr-8" />
                             <ScanLine className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                          </div>
                        </TableCell>
                        <TableCell><Input placeholder="Ej: Resma de Papel Bond A4" value={p.description} onChange={e => handleProductChange(p.id, 'description', e.target.value)} className="h-8" /></TableCell>
                        <TableCell><Input type="number" value={p.quantity} onChange={e => handleProductChange(p.id, 'quantity', parseInt(e.target.value, 10) || 0)} className="h-8 text-center" /></TableCell>
                        <TableCell><Input type="number" value={p.costPrice} onChange={e => handleProductChange(p.id, 'costPrice', parseFloat(e.target.value) || 0)} className="h-8 text-right" /></TableCell>
                        <TableCell>
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button variant={'outline'} size="sm" className={cn('w-full justify-start text-left font-normal h-8', !p.expirationDate && 'text-muted-foreground')}>
                                <CalendarIcon className="mr-2 h-4 w-4" />
                                {p.expirationDate ? format(p.expirationDate, 'P', { locale: es }) : <span className="text-xs">Opcional</span>}
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0">
                              <Calendar mode="single" selected={p.expirationDate} onSelect={(date) => handleProductChange(p.id, 'expirationDate', date)} locale={es} />
                            </PopoverContent>
                          </Popover>
                        </TableCell>
                        <TableCell className="text-right font-mono">{formatCurrency(p.quantity * p.costPrice)}</TableCell>
                        <TableCell>
                          <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => removeProductEntry(p.id)}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
            <CardFooter className="flex justify-end border-t p-4">
                <div className="flex items-center gap-4 text-lg font-bold">
                    <span>Total de la Compra:</span>
                    <span className="text-primary">{formatCurrency(totalPurchase)}</span>
                </div>
            </CardFooter>
          </Card>
        </div>
      </main>
    </div>
  );
}
