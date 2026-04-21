'use client';

import { SidebarTrigger } from '@/components/ui/sidebar';
import {
  Search,
  ChevronDown,
  ArrowUpRight,
  Book,
  Plus
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { Separator } from '@/components/ui/separator';

type CuentaMayor = {
  codigo: string;
  nombre: string;
  saldoInicial: number;
  movimientos: number;
  saldoFinal: number;
  status: string;
};

const cuentas: CuentaMayor[] = [
  // {
  //   codigo: '1.1.02',
  //   nombre: 'Bancos',
  //   saldoInicial: 50000.00,
  //   movimientos: 4,
  //   saldoFinal: 51808.20,
  //   status: 'Activo',
  // },
  // {
  //   codigo: '1.1.01',
  //   nombre: 'Caja',
  //   saldoInicial: 5000.00,
  //   movimientos: 3,
  //   saldoFinal: 5850.00,
  //   status: 'Activo',
  // },
];

const formatCurrency = (value: number) => {
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

export default function LibroMayorPage() {
  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Libro Mayor
            </h1>
            <p className="text-sm text-muted-foreground">
              Movimientos detallados por cuenta contable
            </p>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-4xl space-y-6">
          <div className="flex flex-col items-center gap-4 md:flex-row">
            <div className="relative w-full flex-grow">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
              <Input
                placeholder="Buscar cuenta por nombre o código..."
                className="w-full pl-10"
              />
            </div>
            <div className="relative w-full md:max-w-xs">
              <Button
                variant="outline"
                className="w-full justify-between text-muted-foreground"
              >
                Este mes
                <ChevronDown className="h-4 w-4" />
              </Button>
            </div>
          </div>
          <div className="space-y-4">
            {cuentas.length > 0 ? cuentas.map((cuenta) => (
              <Card key={cuenta.codigo} className="overflow-hidden shadow-sm rounded-[5px]">
                <CardHeader className="flex flex-row items-start justify-between gap-4 p-4">
                  <div>
                    <p className="text-xs font-mono text-muted-foreground">{cuenta.codigo}</p>
                    <h3 className="text-lg font-semibold tracking-tight">
                      {cuenta.nombre}
                    </h3>
                  </div>
                   <Badge
                      variant="outline"
                      className="border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-400"
                    >
                      {cuenta.status}
                    </Badge>
                </CardHeader>
                <CardContent className="px-4 pb-4">
                    <div className="space-y-3 text-sm">
                        <div className="flex justify-between items-center">
                            <span className="text-muted-foreground">Saldo Inicial:</span>
                            <span className="font-medium">{formatCurrency(cuenta.saldoInicial)}</span>
                        </div>
                         <div className="flex justify-between items-center">
                            <span className="text-muted-foreground">Movimientos:</span>
                            <span className="font-medium">{cuenta.movimientos}</span>
                        </div>
                        <Separator />
                         <div className="flex justify-between items-center font-semibold text-base">
                            <span className="text-foreground">Saldo Final:</span>
                            <div className="flex items-center gap-1 text-green-600 dark:text-green-500">
                                <ArrowUpRight className="h-4 w-4"/>
                                <span>{formatCurrency(cuenta.saldoFinal)}</span>
                            </div>
                        </div>
                    </div>
                </CardContent>
                <CardFooter className="bg-muted/50 px-4 py-2">
                     <Link
                        href={`/libro-mayor/${cuenta.codigo}`}
                        className="text-sm font-medium text-primary hover:underline"
                    >
                       Ver detalle &gt;
                    </Link>
                </CardFooter>
              </Card>
            )) : (
                 <Card className="rounded-[5px]">
                    <CardContent className="flex flex-col items-center justify-center gap-4 p-8 text-center">
                        <Book className="h-12 w-12 text-muted-foreground" />
                        <h3 className="text-xl font-semibold text-foreground">No hay cuentas con movimientos</h3>
                        <p className="text-sm text-muted-foreground">Cuando registres asientos contables, las cuentas mayorizadas aparecerán aquí.</p>
                        <Button asChild className="rounded-[3px]">
                            <Link href="/libro-diario/nuevo">
                                <Plus className="mr-2 h-4 w-4" />
                                Registrar Asiento
                            </Link>
                        </Button>
                    </CardContent>
                </Card>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
