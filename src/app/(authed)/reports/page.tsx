'use client';

import { useState } from 'react';
import { format, parseISO, startOfMonth } from 'date-fns';
import { es } from 'date-fns/locale';
import { Calendar as CalendarIcon, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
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
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { cn } from '@/lib/utils';

type ReportType =
  | 'libro-diario'
  | 'balance-comprobacion'
  | 'inventario'
  | 'proveedores'
  | 'clientes';

type Company = {
  name?: string;
  legalName?: string;
  ruc?: string;
  country?: string;
  currency?: string;
  plan?: string;
};

type TrialBalanceRow = {
  code: string;
  account: string;
  debe: number;
  haber: number;
  balance: number;
};

type JournalReportRow = {
  entryId: string;
  date: string;
  description: string;
  account: string;
  debe: number;
  haber: number;
  status: string;
};

type InventoryRow = {
  codigo: string;
  nombre: string;
  categoria: string;
  unidad: string;
  cantidad: number;
  costoUnitario: number;
  valor: number;
  proveedores: string;
};

type SupplierRow = {
  nombre: string;
  ruc: string;
  email: string;
  telefono: string;
  estado: string;
  productos: number;
};

type CustomerRow = {
  nombre: string;
  ruc: string;
  email: string;
  telefono: string;
  estado: string;
};

type ReportTotals = {
  journalDebe: number;
  journalHaber: number;
  trialDebe: number;
  trialHaber: number;
  inventoryValue: number;
};

const REPORT_TITLES: Record<ReportType, string> = {
  'libro-diario': 'Libro Diario',
  'balance-comprobacion': 'Balance de Comprobacion',
  inventario: 'Inventario Valorizado',
  proveedores: 'Directorio de Proveedores',
  clientes: 'Directorio de Clientes',
};

function parseReportDate(value?: string) {
  if (!value) return null;
  try {
    return parseISO(value.length === 10 ? `${value}T00:00:00` : value);
  } catch {
    return null;
  }
}

function formatCurrency(value: number, currency = 'USD') {
  return new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatDate(value?: string) {
  const parsed = parseReportDate(value);
  return parsed ? format(parsed, 'dd/MM/yyyy', { locale: es }) : '-';
}

export default function ReportsPage() {
  const [reportType, setReportType] = useState<ReportType>('libro-diario');
  const [startDate, setStartDate] = useState<Date | undefined>(startOfMonth(new Date()));
  const [endDate, setEndDate] = useState<Date | undefined>(new Date());
  const [showReport, setShowReport] = useState(false);

  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId;
  const [company, setCompany] = useState<Company | null>(null);
  const [journalRows, setJournalRows] = useState<JournalReportRow[]>([]);
  const [trialBalanceRows, setTrialBalanceRows] = useState<TrialBalanceRow[]>([]);
  const [inventoryRows, setInventoryRows] = useState<InventoryRow[]>([]);
  const [supplierRows, setSupplierRows] = useState<SupplierRow[]>([]);
  const [customerRows, setCustomerRows] = useState<CustomerRow[]>([]);
  const [totals, setTotals] = useState<ReportTotals>({
    journalDebe: 0,
    journalHaber: 0,
    trialDebe: 0,
    trialHaber: 0,
    inventoryValue: 0,
  });
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const companyName = company?.legalName || company?.name || 'Empresa sin nombre';
  const currency = company?.currency || 'USD';
  const generatedAt = new Date();

  const activeRowsCount =
    reportType === 'libro-diario'
      ? journalRows.length
      : reportType === 'balance-comprobacion'
        ? trialBalanceRows.length
        : reportType === 'inventario'
          ? inventoryRows.length
          : reportType === 'proveedores'
            ? supplierRows.length
            : customerRows.length;

  const handleGenerateReport = async () => {
    if (!companyId || !user || !reportType || !startDate || !endDate) return;

    setShowReport(true);
    setIsLoading(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/reports/generate?companyId=${encodeURIComponent(companyId)}&reportType=${encodeURIComponent(reportType)}&startDate=${encodeURIComponent(format(startDate, 'yyyy-MM-dd'))}&endDate=${encodeURIComponent(format(endDate, 'yyyy-MM-dd'))}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo generar el reporte.');

      setCompany(result.company ?? null);
      setJournalRows(result.journalRows ?? []);
      setTrialBalanceRows(result.trialBalanceRows ?? []);
      setInventoryRows(result.inventoryRows ?? []);
      setSupplierRows(result.supplierRows ?? []);
      setCustomerRows(result.customerRows ?? []);
      setTotals(
        result.totals ?? {
          journalDebe: 0,
          journalHaber: 0,
          trialDebe: 0,
          trialHaber: 0,
          inventoryValue: 0,
        }
      );
      setLoadError(null);
    } catch (error: any) {
      setCompany(null);
      setJournalRows([]);
      setTrialBalanceRows([]);
      setInventoryRows([]);
      setSupplierRows([]);
      setCustomerRows([]);
      setLoadError(error.message || 'No se pudo generar el reporte.');
    } finally {
      setIsLoading(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const buildExportRows = () => {
    if (reportType === 'libro-diario') {
      return journalRows.map((row) => ({
        Fecha: formatDate(row.date),
        Asiento: row.entryId,
        Cuenta: row.account,
        Descripcion: row.description,
        Debe: row.debe,
        Haber: row.haber,
        Estado: row.status,
      }));
    }

    if (reportType === 'balance-comprobacion') {
      return trialBalanceRows.map((row) => ({
        Codigo: row.code,
        Cuenta: row.account,
        Debe: row.debe,
        Haber: row.haber,
        Saldo: row.balance,
      }));
    }

    if (reportType === 'inventario') {
      return inventoryRows.map((row) => ({
        Codigo: row.codigo,
        Producto: row.nombre,
        Categoria: row.categoria,
        Unidad: row.unidad,
        Cantidad: row.cantidad,
        'Costo unitario': row.costoUnitario,
        'Valor inventario': row.valor,
        Proveedores: row.proveedores,
      }));
    }

    if (reportType === 'proveedores') {
      return supplierRows.map((row) => ({
        Proveedor: row.nombre,
        RUC: row.ruc,
        Email: row.email,
        Telefono: row.telefono,
        Estado: row.estado,
        Productos: row.productos,
      }));
    }

    return customerRows.map((row) => ({
      Cliente: row.nombre,
      RUC: row.ruc,
      Email: row.email,
      Telefono: row.telefono,
      Estado: row.estado,
    }));
  };

  const handleExportExcel = async () => {
    const rows = buildExportRows() as Record<string, unknown>[];
    const ExcelJS = (await import('exceljs')).default;
    const { downloadWorkbook } = await import('@/lib/excel');
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'ContabFlow';
    const sheet = workbook.addWorksheet('Reporte');

    sheet.addRow([REPORT_TITLES[reportType]]).font = { bold: true, size: 14 };
    sheet.addRow(['Empresa', companyName]);
    sheet.addRow([
      'Periodo',
      `${startDate ? format(startDate, 'dd/MM/yyyy') : '—'} a ${endDate ? format(endDate, 'dd/MM/yyyy') : '—'}`,
    ]);
    sheet.addRow([]);

    const headers = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
    if (headers.length) {
      const headerRow = sheet.addRow(headers);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.eachCell((cell) => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B57B8' } };
      });
      for (const row of rows) {
        sheet.addRow(headers.map((h) => (row[h] ?? '') as string | number));
      }
      sheet.columns.forEach((column, i) => {
        const longest = Math.max(
          String(headers[i] ?? '').length,
          ...rows.map((row) => String(row[headers[i]] ?? '').length)
        );
        column.width = Math.min(60, Math.max(12, longest + 2));
      });
      sheet.views = [{ state: 'frozen', ySplit: 5 }];
    }

    await downloadWorkbook(workbook, `contabflow-${reportType}-${format(new Date(), 'yyyy-MM-dd')}.xlsx`);
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden;
          }

          #report-output,
          #report-output * {
            visibility: visible;
          }

          #report-output {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            border: 0 !important;
            box-shadow: none !important;
          }

          .report-print-hidden {
            display: none !important;
          }
        }
      `}</style>

      <header className="report-print-hidden flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Reportes
            </h1>
            <p className="text-sm text-muted-foreground">
              Informes conectados con contabilidad, inventario, clientes y proveedores.
            </p>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-7xl space-y-6">
          <Card className="report-print-hidden rounded-[5px]">
            <CardHeader>
              <CardTitle className="font-headline text-xl">Generador de reportes</CardTitle>
              <CardDescription>
                Selecciona el informe y el periodo que necesitas revisar o exportar.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-6 md:grid-cols-[1.2fr_1fr_1fr]">
                <div className="space-y-2">
                  <Label htmlFor="report-type">Tipo de reporte</Label>
                  <Select value={reportType} onValueChange={(value) => setReportType(value as ReportType)}>
                    <SelectTrigger id="report-type" className="rounded-[3px]">
                      <SelectValue placeholder="Seleccionar reporte..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="libro-diario">Libro Diario</SelectItem>
                      <SelectItem value="balance-comprobacion">Balance de Comprobacion</SelectItem>
                      <SelectItem value="inventario">Inventario Valorizado</SelectItem>
                      <SelectItem value="proveedores">Proveedores</SelectItem>
                      <SelectItem value="clientes">Clientes</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="start-date">Fecha desde</Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        id="start-date"
                        variant="outline"
                        className={cn(
                          'w-full justify-start rounded-[3px] text-left font-normal',
                          !startDate && 'text-muted-foreground'
                        )}
                      >
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {startDate ? format(startDate, 'PPP', { locale: es }) : 'Elige una fecha'}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0">
                      <Calendar mode="single" selected={startDate} onSelect={setStartDate} initialFocus locale={es} />
                    </PopoverContent>
                  </Popover>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="end-date">Fecha hasta</Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        id="end-date"
                        variant="outline"
                        className={cn(
                          'w-full justify-start rounded-[3px] text-left font-normal',
                          !endDate && 'text-muted-foreground'
                        )}
                      >
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {endDate ? format(endDate, 'PPP', { locale: es }) : 'Elige una fecha'}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0">
                      <Calendar mode="single" selected={endDate} onSelect={setEndDate} initialFocus locale={es} />
                    </PopoverContent>
                  </Popover>
                </div>
              </div>
            </CardContent>
            <CardFooter className="flex flex-col gap-3 border-t px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">
                Los reportes se generan con datos reales de la empresa activa.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() => void handleGenerateReport()}
                  className="rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90"
                  disabled={!reportType || !startDate || !endDate}
                >
                  Generar reporte
                </Button>
                <Button
                  variant="outline"
                  onClick={handlePrint}
                  className="rounded-[3px]"
                  disabled={!showReport || isLoading}
                >
                  <Printer className="mr-2 h-4 w-4" />
                  Imprimir / PDF
                </Button>
                <Button
                  variant="outline"
                  onClick={handleExportExcel}
                  className="rounded-[3px] border-[#1d6f42] text-[#1d6f42] hover:bg-[#1d6f42] hover:text-white"
                  disabled={!showReport || isLoading}
                >
                  <FileSpreadsheet className="mr-2 h-4 w-4" />
                  Excel
                </Button>
              </div>
            </CardFooter>
          </Card>

          {showReport && (
            <section id="report-output" className="overflow-hidden rounded-[5px] border bg-white text-slate-950 shadow-sm">
              <div className="border-b bg-slate-950 px-8 py-6 text-white">
                <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.25em] text-slate-300">
                      ContabFlow
                    </p>
                    <h2 className="mt-2 text-2xl font-bold">{REPORT_TITLES[reportType]}</h2>
                    <p className="mt-1 text-sm text-slate-300">
                      {companyName}
                      {company?.ruc ? ` | RUC ${company.ruc}` : ''}
                    </p>
                  </div>
                  <div className="text-left text-sm md:text-right">
                    <p>Periodo: {startDate ? format(startDate, 'dd/MM/yyyy') : '-'} al {endDate ? format(endDate, 'dd/MM/yyyy') : '-'}</p>
                    <p>Generado: {format(generatedAt, 'dd/MM/yyyy HH:mm')}</p>
                    <p>Moneda: {currency}</p>
                  </div>
                </div>
              </div>

              <div className="grid gap-4 border-b bg-slate-50 px-8 py-4 sm:grid-cols-3">
                <div>
                  <p className="text-xs font-semibold uppercase text-slate-500">Registros</p>
                  <p className="text-2xl font-bold">{activeRowsCount}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase text-slate-500">Estado</p>
                  <Badge variant="outline" className="mt-1 bg-white">
                    Datos en tiempo real
                  </Badge>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase text-slate-500">Responsable</p>
                  <p className="font-medium">{user?.email || userProfile?.email || 'Usuario actual'}</p>
                </div>
              </div>

              <div className="px-8 py-6">
                {isLoading ? (
                  <div className="space-y-3">
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                  </div>
                ) : loadError ? (
                  <Alert variant="destructive" className="rounded-[5px]">
                    <FileText className="h-4 w-4" />
                    <AlertTitle>No se pudo generar el reporte</AlertTitle>
                    <AlertDescription>{loadError}</AlertDescription>
                  </Alert>
                ) : activeRowsCount === 0 ? (
                  <Alert className="rounded-[5px]">
                    <FileText className="h-4 w-4" />
                    <AlertTitle>Sin resultados</AlertTitle>
                    <AlertDescription>
                      No hay datos para los filtros seleccionados.
                    </AlertDescription>
                  </Alert>
                ) : (
                  <>
                    {reportType === 'libro-diario' && (
                      <div className="overflow-x-auto rounded-md border">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Fecha</TableHead>
                              <TableHead>Asiento</TableHead>
                              <TableHead>Cuenta</TableHead>
                              <TableHead>Descripcion</TableHead>
                              <TableHead>Estado</TableHead>
                              <TableHead className="text-right">Debe</TableHead>
                              <TableHead className="text-right">Haber</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {journalRows.map((row, index) => (
                              <TableRow key={`${row.entryId}-${row.account}-${index}`}>
                                <TableCell>{formatDate(row.date)}</TableCell>
                                <TableCell className="font-mono text-xs">{row.entryId}</TableCell>
                                <TableCell>{row.account}</TableCell>
                                <TableCell>{row.description}</TableCell>
                                <TableCell>{row.status}</TableCell>
                                <TableCell className="text-right">{formatCurrency(row.debe, currency)}</TableCell>
                                <TableCell className="text-right">{formatCurrency(row.haber, currency)}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                          <TableFooter>
                            <TableRow>
                              <TableCell colSpan={5}>Totales</TableCell>
                              <TableCell className="text-right">{formatCurrency(totals.journalDebe, currency)}</TableCell>
                              <TableCell className="text-right">{formatCurrency(totals.journalHaber, currency)}</TableCell>
                            </TableRow>
                          </TableFooter>
                        </Table>
                      </div>
                    )}

                    {reportType === 'balance-comprobacion' && (
                      <div className="overflow-x-auto rounded-md border">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Codigo</TableHead>
                              <TableHead>Cuenta</TableHead>
                              <TableHead className="text-right">Debe</TableHead>
                              <TableHead className="text-right">Haber</TableHead>
                              <TableHead className="text-right">Saldo</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {trialBalanceRows.map((row) => (
                              <TableRow key={`${row.code}-${row.account}`}>
                                <TableCell className="font-mono">{row.code}</TableCell>
                                <TableCell>{row.account}</TableCell>
                                <TableCell className="text-right">{formatCurrency(row.debe, currency)}</TableCell>
                                <TableCell className="text-right">{formatCurrency(row.haber, currency)}</TableCell>
                                <TableCell className="text-right">{formatCurrency(row.balance, currency)}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                          <TableFooter>
                            <TableRow>
                              <TableCell colSpan={2}>Sumas iguales</TableCell>
                              <TableCell className="text-right">{formatCurrency(totals.trialDebe, currency)}</TableCell>
                              <TableCell className="text-right">{formatCurrency(totals.trialHaber, currency)}</TableCell>
                              <TableCell className="text-right">{formatCurrency(totals.trialDebe - totals.trialHaber, currency)}</TableCell>
                            </TableRow>
                          </TableFooter>
                        </Table>
                      </div>
                    )}

                    {reportType === 'inventario' && (
                      <div className="overflow-x-auto rounded-md border">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Codigo</TableHead>
                              <TableHead>Producto</TableHead>
                              <TableHead>Categoria</TableHead>
                              <TableHead>Unidad</TableHead>
                              <TableHead className="text-right">Cantidad</TableHead>
                              <TableHead className="text-right">Costo unitario</TableHead>
                              <TableHead className="text-right">Valor</TableHead>
                              <TableHead>Proveedores</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {inventoryRows.map((row) => (
                              <TableRow key={row.codigo}>
                                <TableCell className="font-mono">{row.codigo}</TableCell>
                                <TableCell>{row.nombre}</TableCell>
                                <TableCell>{row.categoria}</TableCell>
                                <TableCell>{row.unidad}</TableCell>
                                <TableCell className="text-right">{row.cantidad.toLocaleString('es-EC')}</TableCell>
                                <TableCell className="text-right">{formatCurrency(row.costoUnitario, currency)}</TableCell>
                                <TableCell className="text-right">{formatCurrency(row.valor, currency)}</TableCell>
                                <TableCell>{row.proveedores}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                          <TableFooter>
                            <TableRow>
                              <TableCell colSpan={6}>Valor total del inventario</TableCell>
                              <TableCell className="text-right">{formatCurrency(totals.inventoryValue, currency)}</TableCell>
                              <TableCell />
                            </TableRow>
                          </TableFooter>
                        </Table>
                      </div>
                    )}

                    {reportType === 'proveedores' && (
                      <div className="overflow-x-auto rounded-md border">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Proveedor</TableHead>
                              <TableHead>RUC</TableHead>
                              <TableHead>Email</TableHead>
                              <TableHead>Telefono</TableHead>
                              <TableHead>Estado</TableHead>
                              <TableHead className="text-right">Productos vinculados</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {supplierRows.map((row) => (
                              <TableRow key={`${row.ruc}-${row.nombre}`}>
                                <TableCell>{row.nombre}</TableCell>
                                <TableCell>{row.ruc}</TableCell>
                                <TableCell>{row.email}</TableCell>
                                <TableCell>{row.telefono}</TableCell>
                                <TableCell>{row.estado}</TableCell>
                                <TableCell className="text-right">{row.productos}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    )}

                    {reportType === 'clientes' && (
                      <div className="overflow-x-auto rounded-md border">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Cliente</TableHead>
                              <TableHead>RUC</TableHead>
                              <TableHead>Email</TableHead>
                              <TableHead>Telefono</TableHead>
                              <TableHead>Estado</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {customerRows.map((row) => (
                              <TableRow key={`${row.ruc}-${row.nombre}`}>
                                <TableCell>{row.nombre}</TableCell>
                                <TableCell>{row.ruc}</TableCell>
                                <TableCell>{row.email}</TableCell>
                                <TableCell>{row.telefono}</TableCell>
                                <TableCell>{row.estado}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="border-t bg-slate-50 px-8 py-4 text-xs text-slate-600">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <p>
                    Reporte generado por ContabFlow. Documento interno para revision administrativa y contable.
                  </p>
                  <p>
                    {companyName} | {format(generatedAt, 'dd/MM/yyyy HH:mm')}
                  </p>
                </div>
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
