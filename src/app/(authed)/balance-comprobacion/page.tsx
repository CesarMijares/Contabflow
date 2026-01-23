'use client';

import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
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
  TableFooter,
} from '@/components/ui/table';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { Calendar as CalendarIcon, Printer, Download } from 'lucide-react';
import { useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { CheckCircle2, TriangleAlert } from 'lucide-react';

const trialBalanceData = [
  { codigo: '1.1.02', cuenta: 'Bancos', debe: 51808.2, haber: 0 },
  { codigo: '4.1.01', cuenta: 'Ventas', debe: 0, haber: 2450.0 },
  { codigo: '2.1.02', cuenta: 'IVA por Pagar', debe: 0, haber: 294.0 },
  { codigo: '5.1.01', cuenta: 'Servicios Básicos', debe: 235.8, haber: 0 },
  { codigo: '1.2.01', cuenta: 'Inventario', debe: 4200.0, haber: 0 },
];

const formatCurrency = (value: number) => {
  return value !== 0
    ? `$${value.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`
    : '';
};

export default function BalanceComprobacionPage() {
  const [date, setDate] = useState<Date | undefined>(new Date(2026, 0, 5));

  const totalDebe = trialBalanceData.reduce((sum, item) => sum + item.debe, 0);
  const totalHaber = trialBalanceData.reduce((sum, item) => sum + item.haber, 0);
  const diferencia = totalDebe - totalHaber;
  const isBalanced = diferencia === 0;

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Balance de Comprobación
            </h1>
            <p className="text-sm text-muted-foreground">
              Verifica la igualdad de débitos y créditos.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" className="rounded-[3px]">
            <Download className="mr-2 h-4 w-4" />
            Exportar
          </Button>
          <Button className="rounded-[3px]">
            <Printer className="mr-2 h-4 w-4" />
            Imprimir
          </Button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-4xl space-y-6">
          <Card className="rounded-[5px]">
            <CardHeader>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="font-headline text-xl">
                    Informe de Comprobación
                  </CardTitle>
                  <CardDescription>
                    Resume los saldos de todas las cuentas del libro mayor.
                  </CardDescription>
                </div>
                <div className="w-full sm:w-auto">
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant={'outline'}
                        className={cn(
                          'w-full justify-start text-left font-normal rounded-[3px]',
                          !date && 'text-muted-foreground'
                        )}
                      >
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {date ? (
                          <span>
                            Al {format(date, 'PPP', { locale: es })}
                          </span>
                        ) : (
                          <span>Elige una fecha</span>
                        )}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0">
                      <Calendar
                        mode="single"
                        selected={date}
                        onSelect={setDate}
                        initialFocus
                        locale={es}
                      />
                    </PopoverContent>
                  </Popover>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="w-[150px]">Código</TableHead>
                      <TableHead>Nombre de la Cuenta</TableHead>
                      <TableHead className="text-right">Debe</TableHead>
                      <TableHead className="text-right">Haber</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {trialBalanceData.map((item) => (
                      <TableRow key={item.codigo}>
                        <TableCell className="font-mono">{item.codigo}</TableCell>
                        <TableCell className="font-medium">
                          {item.cuenta}
                        </TableCell>
                        <TableCell className="text-right font-mono">
                          {formatCurrency(item.debe)}
                        </TableCell>
                        <TableCell className="text-right font-mono">
                          {formatCurrency(item.haber)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow className="bg-muted font-bold hover:bg-muted">
                      <TableCell colSpan={2}>SUMAS IGUALES</TableCell>
                      <TableCell className="text-right font-mono text-blue-600">
                        {formatCurrency(totalDebe)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-blue-600">
                        {formatCurrency(totalHaber)}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </div>
              <div className="mt-4">
                {isBalanced ? (
                  <Alert className="rounded-[5px] border-green-300 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-950/50 dark:text-green-300">
                    <CheckCircle2 className="h-4 w-4 text-green-600" />
                    <AlertTitle className="font-semibold">
                      Balance Correcto
                    </AlertTitle>
                    <AlertDescription>
                      La suma total del debe y del haber son iguales.
                    </AlertDescription>
                  </Alert>
                ) : (
                  <Alert variant="destructive" className="rounded-[5px]">
                    <TriangleAlert className="h-4 w-4" />
                    <AlertTitle className="font-semibold">
                      Balance Incorrecto
                    </AlertTitle>
                    <AlertDescription>
                      Hay una diferencia de {formatCurrency(Math.abs(diferencia))}. Revisa los asientos.
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
