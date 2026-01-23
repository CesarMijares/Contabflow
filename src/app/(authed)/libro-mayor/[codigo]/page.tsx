'use client';

import Link from 'next/link';
import {
  ArrowLeft,
  Upload,
  Printer,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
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
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';

const cuenta = {
  codigo: '1.1.02',
  nombre: 'Bancos',
  status: 'Activo',
};

const tAccount = {
    debe: [
        { description: 'Saldo Inicial', amount: 50000.00, date: '', ref: '' },
        { description: 'Venta según FAC 000245', amount: 2744.00, date: '2026-01-02', ref: 'AS-2026-001' },
        { description: 'Depósito cliente', amount: 3500.00, date: '2025-12-30', ref: 'AS-2025-450' },
    ],
    haber: [
        { description: 'Pago servicios básicos', amount: 235.80, date: '2026-01-02', ref: 'AS-2026-002' },
        { description: 'Compra inventario', amount: 4200.00, date: '2026-01-01', ref: 'AS-2026-003' },
    ]
};

const movimientos = [
  { fecha: '', ref: '', descripcion: 'Saldo Inicial', debe: 50000.00, haber: 0, saldo: 50000.00 },
  { fecha: '2026-01-02', ref: 'AS-2026-001', descripcion: 'Venta según FAC 000245', debe: 2744.00, haber: 0, saldo: 52744.00 },
  { fecha: '2026-01-02', ref: 'AS-2026-002', descripcion: 'Pago servicios básicos', debe: 0, haber: 235.80, saldo: 52508.20 },
  { fecha: '2026-01-01', ref: 'AS-2026-003', descripcion: 'Compra inventario', debe: 0, haber: 4200.00, saldo: 48308.20 },
  { fecha: '2025-12-30', ref: 'AS-2025-458', descripcion: 'Depósito cliente', debe: 3500.00, haber: 0, saldo: 51808.20 },
];

const formatCurrency = (value: number) => {
  return value !== 0
    ? `$${value.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`
    : '-';
};

const totalDebe = tAccount.debe.reduce((sum, item) => sum + item.amount, 0);
const totalHaber = tAccount.haber.reduce((sum, item) => sum + item.amount, 0);
const saldoFinal = totalDebe - totalHaber;


export default function DetalleCuentaPage() {
  return (
    <div className="flex min-h-screen w-full flex-col bg-muted/40">
      <div className="flex-1 space-y-6 p-4 sm:p-6 md:p-8">
        <div className="flex items-center justify-between">
            <div className='flex flex-col gap-2'>
                <Button variant="link" className="p-0 h-auto self-start" asChild>
                    <Link href="/libro-mayor"><ArrowLeft className="mr-2 h-4 w-4" />Volver al listado</Link>
                </Button>
                <h1 className="font-headline text-3xl font-bold">
                {cuenta.nombre}
                </h1>
                <p className="text-muted-foreground">
                Código: {cuenta.codigo} • <span className='text-green-600'>{cuenta.status}</span>
                </p>
            </div>
            <div className='flex items-center gap-2'>
                <Button variant="outline">
                    <Upload className="mr-2 h-4 w-4" />
                    Exportar
                </Button>
                <Button className="bg-[#1e61f0] hover:bg-[#1e61f0]/90">
                    <Printer className="mr-2 h-4 w-4" />
                    Imprimir
                </Button>
            </div>
        </div>

        <Card>
            <CardHeader className="text-center">
                <CardTitle className="font-headline text-2xl">{cuenta.nombre}</CardTitle>
                <p className="text-sm text-muted-foreground">Cuenta: {cuenta.codigo}</p>
            </CardHeader>
            <CardContent>
                <div className="border rounded-lg overflow-hidden">
                    <div className="grid grid-cols-2">
                        <div className="bg-slate-800 text-white p-2 text-center font-bold">DEBE</div>
                        <div className="bg-slate-800 text-white p-2 text-center font-bold">HABER</div>
                    </div>
                    <div className="grid grid-cols-2">
                        <div className="border-r">
                             {tAccount.debe.map((item, index) => (
                                <div key={index} className="flex justify-between p-3 border-b">
                                    <div>
                                        <p className="font-medium">{item.description}</p>
                                        {(item.date || item.ref) && <p className="text-xs text-muted-foreground">{item.date} • {item.ref}</p>}
                                    </div>
                                    <p className="font-mono">{formatCurrency(item.amount)}</p>
                                </div>
                            ))}
                        </div>
                        <div>
                             {tAccount.haber.map((item, index) => (
                                <div key={index} className="flex justify-between p-3 border-b">
                                     <div>
                                        <p className="font-medium">{item.description}</p>
                                        {(item.date || item.ref) && <p className="text-xs text-muted-foreground">{item.date} • {item.ref}</p>}
                                    </div>
                                    <p className="font-mono">{formatCurrency(item.amount)}</p>
                                </div>
                            ))}
                        </div>
                    </div>
                     <div className="grid grid-cols-2">
                        <div className="flex justify-between font-bold p-3 border-r bg-muted/50">
                            <span>TOTAL DEBE:</span>
                            <span className="font-mono text-blue-600">{formatCurrency(totalDebe)}</span>
                        </div>
                         <div className="flex justify-between font-bold p-3 bg-muted/50">
                            <span>TOTAL HABER:</span>
                            <span className="font-mono text-blue-600">{formatCurrency(totalHaber)}</span>
                        </div>
                    </div>
                     <div className="grid grid-cols-2">
                        <div className="border-r"></div>
                         <div className="flex justify-between font-bold p-3">
                            <span>Saldo Final (Deudor):</span>
                            <span className="font-mono text-green-600">{formatCurrency(saldoFinal)}</span>
                        </div>
                    </div>
                </div>
            </CardContent>
        </Card>

        <Card>
            <CardHeader>
                 <CardTitle className="font-headline text-xl">
                    Movimientos Detallados
                </CardTitle>
            </CardHeader>
            <CardContent>
                 <div className="overflow-x-auto rounded-md border">
                    <Table>
                        <TableHeader>
                        <TableRow className="bg-muted/50 hover:bg-muted/50">
                            <TableHead>Fecha</TableHead>
                            <TableHead>Referencia</TableHead>
                            <TableHead>Descripción</TableHead>
                            <TableHead className="text-right">Debe</TableHead>
                            <TableHead>Haber</TableHead>
                            <TableHead className="text-right">Saldo</TableHead>
                        </TableRow>
                        </TableHeader>
                        <TableBody>
                        {movimientos.map((mov, index) => (
                            <TableRow key={index} className={mov.descripcion === 'Saldo Inicial' || mov.descripcion === 'Saldo Final' ? 'bg-muted/50 font-bold' : ''}>
                                <TableCell>{mov.fecha}</TableCell>
                                <TableCell className="text-muted-foreground">{mov.ref}</TableCell>
                                <TableCell className="font-medium">{mov.descripcion}</TableCell>
                                <TableCell className="text-right font-mono">{formatCurrency(mov.debe)}</TableCell>
                                <TableCell className="text-right font-mono">{formatCurrency(mov.haber)}</TableCell>
                                <TableCell className="text-right font-mono text-blue-600">{formatCurrency(mov.saldo)}</TableCell>
                            </TableRow>
                        ))}
                        </TableBody>
                        <tfoot>
                            <TableRow className="bg-muted/50 font-bold text-foreground hover:bg-muted/50">
                                <TableCell colSpan={3}>SALDO FINAL</TableCell>
                                <TableCell className="text-right font-mono">
                                    {formatCurrency(movimientos.reduce((sum, m) => sum + m.debe, 0) + tAccount.debe.find(i=>i.description === 'Depósito cliente')!.amount)}
                                </TableCell>
                                 <TableCell className="text-right font-mono">
                                    {formatCurrency(movimientos.reduce((sum, m) => sum + m.haber, 0))}
                                </TableCell>
                                <TableCell className="text-right font-mono text-green-600">
                                    {formatCurrency(saldoFinal)}
                                </TableCell>
                            </TableRow>
                        </tfoot>
                    </Table>
                </div>
            </CardContent>
        </Card>

      </div>
    </div>
  );
}
