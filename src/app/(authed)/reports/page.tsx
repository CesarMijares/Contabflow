'use client';

import { useState } from 'react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
  CardFooter
} from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { Calendar as CalendarIcon, FileType, FileText } from 'lucide-react';
import { cn } from '@/lib/utils';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export default function ReportsPage() {
  const [reportType, setReportType] = useState<string>('');
  const [startDate, setStartDate] = useState<Date | undefined>();
  const [endDate, setEndDate] = useState<Date | undefined>();
  const [showReport, setShowReport] = useState(false);

  const handleGenerateReport = () => {
    if (reportType && startDate && endDate) {
      setShowReport(true);
    } else {
      // Maybe show a toast message to fill all fields
    }
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Informes Contables
            </h1>
            <p className="text-sm text-muted-foreground">
              Genera y exporta informes detallados
            </p>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-4xl space-y-6">
          <Card className="rounded-[5px]">
            <CardHeader>
              <CardTitle className="font-headline text-xl">
                Generador de Informes
              </CardTitle>
              <CardDescription>
                Selecciona los parámetros para generar tu informe.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-6 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="report-type">Tipo de Informe</Label>
                  <Select value={reportType} onValueChange={setReportType}>
                    <SelectTrigger id="report-type">
                      <SelectValue placeholder="Seleccionar informe..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="libro-diario">Libro Diario</SelectItem>
                      <SelectItem value="balance-general">
                        Balance General
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div />
                <div className="space-y-2">
                  <Label htmlFor="start-date">Fecha desde</Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        id="start-date"
                        variant={'outline'}
                        className={cn(
                          'w-full justify-start text-left font-normal',
                          !startDate && 'text-muted-foreground'
                        )}
                      >
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {startDate ? (
                          format(startDate, 'PPP', { locale: es })
                        ) : (
                          <span>Elige una fecha</span>
                        )}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0">
                      <Calendar
                        mode="single"
                        selected={startDate}
                        onSelect={setStartDate}
                        initialFocus
                        locale={es}
                      />
                    </PopoverContent>
                  </Popover>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="end-date">Fecha hasta</Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        id="end-date"
                        variant={'outline'}
                        className={cn(
                          'w-full justify-start text-left font-normal',
                          !endDate && 'text-muted-foreground'
                        )}
                      >
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {endDate ? (
                          format(endDate, 'PPP', { locale: es })
                        ) : (
                          <span>Elige una fecha</span>
                        )}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0">
                      <Calendar
                        mode="single"
                        selected={endDate}
                        onSelect={setEndDate}
                        initialFocus
                        locale={es}
                      />
                    </PopoverContent>
                  </Popover>
                </div>
              </div>
            </CardContent>
             <CardFooter className="border-t px-6 py-4">
                <Button
                    onClick={handleGenerateReport}
                    className="w-full sm:w-auto bg-[#1e61f0] hover:bg-[#1e61f0]/90 rounded-[3px]"
                >
                    Generar
                </Button>
             </CardFooter>
          </Card>

          {showReport && (
            <Card className="rounded-[5px]">
                <CardHeader>
                    <CardTitle>Resultado del Informe</CardTitle>
                    <CardDescription>
                        {reportType === 'libro-diario' ? 'Libro Diario' : 'Balance General'} del {startDate ? format(startDate, 'P', { locale: es }) : ''} al {endDate ? format(endDate, 'P', { locale: es }) : ''}
                    </CardDescription>
                </CardHeader>
              <CardContent>
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Fecha</TableHead>
                        <TableHead>Cuenta</TableHead>
                        <TableHead>Descripción</TableHead>
                        <TableHead className="text-right">Debe</TableHead>
                        <TableHead className="text-right">Haber</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      <TableRow>
                        <TableCell>02/01/2026</TableCell>
                        <TableCell>1.1.02 - Bancos</TableCell>
                        <TableCell>Venta según FAC 000245</TableCell>
                        <TableCell className="text-right">$2,744.00</TableCell>
                        <TableCell className="text-right">-</TableCell>
                      </TableRow>
                       <TableRow>
                        <TableCell>02/01/2026</TableCell>
                        <TableCell>4.1.01 - Ventas</TableCell>
                        <TableCell>Venta según FAC 000245</TableCell>
                        <TableCell className="text-right">-</TableCell>
                        <TableCell className="text-right">$2,450.00</TableCell>
                      </TableRow>
                       <TableRow>
                        <TableCell>02/01/2026</TableCell>
                        <TableCell>2.1.02 - IVA por Pagar</TableCell>
                        <TableCell>Venta según FAC 000245</TableCell>
                        <TableCell className="text-right">-</TableCell>
                        <TableCell className="text-right">$294.00</TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
              <CardFooter className="flex justify-end gap-2 border-t pt-4">
                <Button variant="outline" className="bg-[#ff0000] text-white hover:bg-[#ff0000]/90 hover:text-white rounded-[3px]">
                  <FileText className="mr-2 h-4 w-4" /> Exportar PDF
                </Button>
                <Button variant="outline" className="bg-[#1d6f42] text-white hover:bg-[#1d6f42]/90 hover:text-white rounded-[3px]">
                  <FileType className="mr-2 h-4 w-4" /> Exportar Excel
                </Button>
              </CardFooter>
            </Card>
          )}
        </div>
      </main>
    </div>
  );
}
