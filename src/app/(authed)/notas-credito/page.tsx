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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Plus, Search, ChevronDown, MoreHorizontal, FileMinus } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { DatePicker } from '../facturacion-fisica/date-picker';
import { Textarea } from '@/components/ui/textarea';

const initialCreditNotes = [
  {
    id: 'NC-001-001-000000010',
    facturaAfectada: 'F-001-001-000000121',
    cliente: 'Global Services Ltd.',
    fechaEmision: '2026-01-08',
    total: 300.0,
    estado: 'Aplicada',
  },
  {
    id: 'NC-001-001-000000009',
    facturaAfectada: 'F-001-001-000000115',
    cliente: 'Innovate Corp.',
    fechaEmision: '2025-12-20',
    total: 50.5,
    estado: 'Anulada',
  },
];

const formatCurrency = (value: number) => {
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

export default function NotasCreditoPage() {
  const { toast } = useToast();
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);

  const handleCreateNote = () => {
    // Logic to call the backend function would go here
    // This function will validate and create the credit note and the journal entry
    
    toast({
        title: 'Nota de Crédito Creada',
        description: 'El documento ha sido emitido y el asiento contable se generó automáticamente.'
    });
    
    setIsCreateDialogOpen(false);
  }

  return (
    <>
      <div className="flex h-full flex-col bg-background">
        <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
          <div className="flex items-center gap-4">
            <SidebarTrigger className="md:hidden" />
            <div className="flex flex-col">
              <h1 className="font-headline text-2xl font-semibold text-foreground">
                Notas de Crédito
              </h1>
              <p className="text-sm text-muted-foreground">
                Gestiona devoluciones, anulaciones y descuentos.
              </p>
            </div>
          </div>
          <DialogTrigger asChild>
            <Button onClick={() => setIsCreateDialogOpen(true)} className="rounded-[3px]">
              <Plus className="mr-2 h-4 w-4" />
              Nueva Nota de Crédito
            </Button>
          </DialogTrigger>
        </header>

        <main className="flex-1 overflow-y-auto p-6">
          <div className="mx-auto max-w-4xl space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Listado de Notas de Crédito</CardTitle>
                 <div className="mt-4 flex flex-col items-center gap-4 md:flex-row">
                    <div className="relative w-full flex-grow">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                        <Input
                        placeholder="Buscar por número, cliente o factura..."
                        className="w-full pl-10"
                        />
                    </div>
                    <div className="relative w-full md:max-w-xs">
                        <Button
                        variant="outline"
                        className="w-full justify-between text-muted-foreground"
                        >
                        Filtrar por estado
                        <ChevronDown className="h-4 w-4" />
                        </Button>
                    </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Número</TableHead>
                        <TableHead>Factura Afectada</TableHead>
                        <TableHead>Cliente</TableHead>
                        <TableHead>Fecha</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                        <TableHead>Estado</TableHead>
                        <TableHead className="w-10"></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                        {initialCreditNotes.map((note) => (
                            <TableRow key={note.id}>
                                <TableCell className="font-mono text-xs">{note.id}</TableCell>
                                <TableCell className="font-mono text-xs text-muted-foreground">{note.facturaAfectada}</TableCell>
                                <TableCell className="font-medium">{note.cliente}</TableCell>
                                <TableCell>{note.fechaEmision}</TableCell>
                                <TableCell className="text-right font-mono">{formatCurrency(note.total)}</TableCell>
                                <TableCell>
                                    <Badge variant={note.estado === 'Aplicada' ? 'default' : 'destructive'} className={note.estado === 'Aplicada' ? 'bg-green-100 text-green-800' : ''}>
                                        {note.estado}
                                    </Badge>
                                </TableCell>
                                <TableCell>
                                    <Button variant="ghost" size="icon" className="h-8 w-8">
                                        <MoreHorizontal className="h-4 w-4" />
                                    </Button>
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </div>
        </main>
      </div>

      <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-headline text-2xl">
              <FileMinus />
              Nueva Nota de Crédito
            </DialogTitle>
            <DialogDescription>
              Emite un documento que modifica una factura de venta ya emitida.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-6 py-4">
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                <div className="space-y-2">
                    <Label htmlFor="nc-date">Fecha de Emisión</Label>
                    <DatePicker />
                </div>
                 <div className="space-y-2">
                    <Label htmlFor="nc-reason">Motivo de Emisión</Label>
                    <Select defaultValue="devolucion">
                        <SelectTrigger id="nc-reason">
                            <SelectValue placeholder="Selecciona un motivo..." />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="devolucion">Devolución de mercadería</SelectItem>
                            <SelectItem value="descuento">Descuento post-factura</SelectItem>
                            <SelectItem value="anulacion">Anulación de factura</SelectItem>
                            <SelectItem value="error">Error en la facturación</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
            </div>
             <div className="space-y-2">
                <Label htmlFor="nc-invoice">Factura que se modifica</Label>
                 <Select>
                    <SelectTrigger id="nc-invoice">
                        <SelectValue placeholder="Selecciona la factura a afectar..." />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="F-001-001-000000123">F-001-001-000000123 (Tech Solutions Inc.)</SelectItem>
                        <SelectItem value="F-001-001-000000121">F-001-001-000000121 (Global Services Ltd.)</SelectItem>
                    </SelectContent>
                </Select>
            </div>
            <div className="space-y-2">
                <Label htmlFor="nc-amount">Valor (Subtotal)</Label>
                <Input id="nc-amount" type="number" placeholder="0.00" />
            </div>
            <div className="space-y-2">
                <Label htmlFor="nc-description">Descripción / Justificación</Label>
                <Textarea id="nc-description" placeholder="Detalla el motivo de la nota de crédito." />
            </div>
            <Card className="bg-muted/50">
                <CardHeader className="pb-2">
                    <CardTitle className="text-base">Impacto Contable (Automático)</CardTitle>
                </CardHeader>
                <CardContent className="text-sm">
                    <p>Al crear esta nota de crédito, se generará el siguiente asiento:</p>
                    <ul className="mt-2 list-disc pl-5 font-mono text-xs">
                        <li><span className="font-semibold text-red-600">DEBE:</span> Ingresos por Ventas</li>
                        <li><span className="font-semibold text-green-600">HABER:</span> Cuentas por Cobrar Clientes</li>
                    </ul>
                </CardContent>
            </Card>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsCreateDialogOpen(false)}>Cancelar</Button>
            <Button onClick={handleCreateNote}>
              Crear y Contabilizar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
