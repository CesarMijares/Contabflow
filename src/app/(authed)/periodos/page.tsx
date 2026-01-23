'use client';

import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardFooter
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
import { cn } from '@/lib/utils';
import { CheckCircle2, Lock, BookLock, CalendarClock } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

const periodos = [
  { anio: 2026, mes: 'Enero', inicio: '01/01/2026', fin: '31/01/2026', estado: 'Abierto' },
  { anio: 2025, mes: 'Diciembre', inicio: '01/12/2025', fin: '31/12/2025', estado: 'Cerrado' },
  { anio: 2025, mes: 'Noviembre', inicio: '01/11/2025', fin: '30/11/2025', estado: 'Cerrado' },
  { anio: 2025, mes: 'Octubre', inicio: '01/10/2025', fin: '31/10/2025', estado: 'Cerrado' },
  { anio: 2025, mes: 'Septiembre', inicio: '01/09/2025', fin: '30/09/2025', estado: 'Cerrado' },
];

export default function PeriodosPage() {
  const periodoActual = periodos.find(p => p.estado === 'Abierto');

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Periodos Contables
            </h1>
            <p className="text-sm text-muted-foreground">
              Gestiona los ciclos contables y realiza los cierres.
            </p>
          </div>
        </div>
      </header>
      
      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-4xl space-y-6">
          <Card className="rounded-[5px]">
            <CardHeader>
              <CardTitle className="font-headline text-xl">
                Cierre de Periodo
              </CardTitle>
              <CardDescription>
                Realiza el cierre del periodo actual para generar los resultados y bloquear los registros.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {periodoActual ? (
                <div className="flex flex-col items-start gap-4 rounded-lg border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-4">
                     <div className="hidden sm:flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10">
                        <CalendarClock className="h-6 w-6 text-primary" />
                     </div>
                    <div>
                      <p className="font-semibold text-foreground">Periodo Actual Abierto</p>
                      <p className="text-2xl font-bold text-primary">
                        {periodoActual.mes} {periodoActual.anio}
                      </p>
                    </div>
                  </div>
                   <AlertDialog>
                    <AlertDialogTrigger asChild>
                       <Button className="w-full sm:w-auto" disabled={!periodoActual}>
                          <Lock className="mr-2 h-4 w-4" />
                          Realizar Cierre Mensual
                       </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>¿Confirmas el cierre del periodo?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Esta acción es irreversible. Una vez cerrado el periodo de <strong>{periodoActual.mes} {periodoActual.anio}</strong>, no podrás agregar ni modificar asientos contables. Se generará el asiento de cierre de resultados.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                        <AlertDialogAction>Confirmar Cierre</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              ) : (
                <div className="flex items-center justify-center p-8 text-center">
                    <p className="text-muted-foreground">No hay periodos abiertos.</p>
                </div>
              )}
            </CardContent>
             <CardFooter className="flex-col items-start gap-4 border-t p-6 md:flex-row md:items-center md:justify-between">
                <div>
                  <h3 className="font-semibold">Cierre Anual</h3>
                  <p className="text-sm text-muted-foreground">
                    El cierre anual se habilita cuando todos los meses del año fiscal están cerrados.
                  </p>
                </div>
                <Button variant="outline" disabled>
                  <BookLock className="mr-2 h-4 w-4" />
                  Realizar Cierre Anual 2025
                </Button>
            </CardFooter>
          </Card>

          <Card className="rounded-[5px]">
            <CardHeader>
              <CardTitle className="font-headline text-xl">
                Historial de Periodos
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>Año</TableHead>
                      <TableHead>Mes</TableHead>
                      <TableHead>Desde</TableHead>
                      <TableHead>Hasta</TableHead>
                      <TableHead className="text-right">Estado</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {periodos.map((p, i) => (
                      <TableRow key={i}>
                        <TableCell className="font-medium">{p.anio}</TableCell>
                        <TableCell>{p.mes}</TableCell>
                        <TableCell className="text-muted-foreground">{p.inicio}</TableCell>
                        <TableCell className="text-muted-foreground">{p.fin}</TableCell>
                        <TableCell className="text-right">
                          <Badge
                            className={cn(
                              'rounded-[5px]',
                              p.estado === 'Abierto'
                                ? 'border-green-200 bg-green-100 text-green-800'
                                : 'border-gray-200 bg-gray-100 text-gray-600'
                            )}
                          >
                             {p.estado === 'Abierto' ? <CheckCircle2 className="mr-1.5 h-3 w-3 text-green-600" /> : <Lock className="mr-1.5 h-3 w-3" />}
                            {p.estado}
                          </Badge>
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
  );
}
