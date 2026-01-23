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
} from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Download, Printer, CheckCircle2, DollarSign, TrendingUp, Clock } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Progress } from '@/components/ui/progress';

const formatCurrency = (value: number) => {
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

const BalanceGeneral = () => {
  const activos = {
    corrientes: 79408.2,
    noCorrientes: 33400.0,
    total: 112808.2,
  };

  const pasivosPatrimonio = {
    pasivosCorrientes: 14066.0,
    pasivosNoCorrientes: 18000.0,
    totalPasivos: 32066.0,
    patrimonio: 80742.2,
    total: 112808.2,
  };

  return (
    <div className='space-y-6'>
      <Card className="rounded-[5px]">
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="font-headline text-xl">
              Balance General
            </CardTitle>
            <CardDescription>Al 05 de Enero de 2026</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline">
              <Download className="mr-2 h-4 w-4" />
              Exportar
            </Button>
            <Button className="bg-primary hover:bg-primary/90">
              <Printer className="mr-2 h-4 w-4" />
              Imprimir
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Activos */}
          <div className="overflow-hidden rounded-md border">
            <div className="bg-primary p-3 font-bold text-primary-foreground">
              ACTIVOS
            </div>
            <div className="space-y-2 p-4">
              <div className="flex justify-between">
                <span>Activos Corrientes</span>
                <span>{formatCurrency(activos.corrientes)}</span>
              </div>
              <div className="flex justify-between">
                <span>Activos No Corrientes</span>
                <span>{formatCurrency(activos.noCorrientes)}</span>
              </div>
            </div>
            <div className="flex justify-between border-t bg-muted/50 p-3 font-bold">
              <span>TOTAL ACTIVOS</span>
              <span className="text-blue-600">
                {formatCurrency(activos.total)}
              </span>
            </div>
          </div>

          {/* Pasivos y Patrimonio */}
          <div className="overflow-hidden rounded-md border">
            <div className="bg-destructive p-3 font-bold text-destructive-foreground">
              PASIVOS Y PATRIMONIO
            </div>
            <div className="space-y-2 p-4">
              <div className="flex justify-between">
                <span>Pasivos Corrientes</span>
                <span>{formatCurrency(pasivosPatrimonio.pasivosCorrientes)}</span>
              </div>
              <div className="flex justify-between">
                <span>Pasivos No Corrientes</span>
                <span>
                  {formatCurrency(pasivosPatrimonio.pasivosNoCorrientes)}
                </span>
              </div>
              <div className="flex justify-between border-t pt-2 font-semibold">
                <span>Total Pasivos</span>
                <span>{formatCurrency(pasivosPatrimonio.totalPasivos)}</span>
              </div>
              <div className="flex justify-between font-semibold">
                <span>Patrimonio</span>
                <span>{formatCurrency(pasivosPatrimonio.patrimonio)}</span>
              </div>
            </div>
            <div className="flex justify-between border-t bg-muted/50 p-3 font-bold">
              <span>TOTAL PASIVO Y PATRIMONIO</span>
              <span className="text-blue-600">
                {formatCurrency(pasivosPatrimonio.total)}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>
      
      <Alert className="border-green-300 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-950/50 dark:text-green-300">
        <CheckCircle2 className="h-4 w-4 text-green-600" />
        <AlertDescription className="font-semibold">
          Balance Cuadrado
        </AlertDescription>
      </Alert>

      <Card className="rounded-[5px]">
        <CardHeader className='flex-row items-center gap-2'>
          <DollarSign className="h-5 w-5 text-muted-foreground" />
          <CardTitle className="font-headline text-lg">
            Ratios de Liquidez
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div>
            <div className="flex justify-between mb-1">
              <span className="text-sm">Razón Corriente</span>
              <span className="font-semibold text-blue-600">5.65</span>
            </div>
            <Progress value={95} className="h-2 [&>div]:bg-blue-500" />
          </div>
          <div>
            <div className="flex justify-between mb-1">
              <span className="text-sm">Prueba Ácida</span>
              <span className="font-semibold text-blue-600">5.35</span>
            </div>
            <Progress value={90} className="h-2 [&>div]:bg-blue-500" />
          </div>
        </CardContent>
      </Card>

      <Card className="rounded-[5px]">
        <CardHeader className='flex-row items-center gap-2'>
          <TrendingUp className="h-5 w-5 text-muted-foreground" />
          <CardTitle className="font-headline text-lg">
            Ratios de Rentabilidad
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="flex justify-between">
            <span>Margen Bruto</span>
            <span className="font-semibold text-green-600">60.16%</span>
          </div>
           <div className="flex justify-between">
            <span>Margen Operacional</span>
            <span className="font-semibold text-green-600">32.78%</span>
          </div>
           <div className="flex justify-between">
            <span>Margen Neto</span>
            <span className="font-semibold text-green-600">24.79%</span>
          </div>
           <div className="flex justify-between">
            <span>ROE</span>
            <span className="font-semibold text-green-600">52.79%</span>
          </div>
        </CardContent>
      </Card>

      <Card className="rounded-[5px]">
        <CardHeader className='flex-row items-center gap-2'>
          <Clock className="h-5 w-5 text-muted-foreground" />
          <CardTitle className="font-headline text-lg">
            Ratios de Endeudamiento
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div>
            <div className="flex justify-between mb-1">
              <span className="text-sm">Razón de Endeudamiento</span>
              <span className="font-semibold text-purple-600">28.43%</span>
            </div>
            <Progress value={28.43} className="h-2 [&>div]:bg-purple-500" />
          </div>
          <div>
            <div className="flex justify-between mb-1">
              <span className="text-sm">Autonomía Financiera</span>
              <span className="font-semibold text-green-600">71.57%</span>
            </div>
            <Progress value={71.57} className="h-2 [&>div]:bg-green-500" />
          </div>
        </CardContent>
      </Card>

    </div>
  );
};

const EstadoResultados = () => {
    const data = {
        totalIngresos: 171930.00,
        costosVentas: -68500.00,
        gastosOperacionales: -47070.00,
    };

    const utilidadBruta = data.totalIngresos + data.costosVentas;
    const margenBruto = (utilidadBruta / data.totalIngresos) * 100;
    
    const utilidadOperacional = utilidadBruta + data.gastosOperacionales;
    const margenOperacional = (utilidadOperacional / data.totalIngresos) * 100;

    const utilidadNeta = utilidadOperacional; // Assuming no other expenses/incomes for now
    const margenNeto = (utilidadNeta / data.totalIngresos) * 100;

    const formatCurrencyNegative = (value: number) => {
        const isNegative = value < 0;
        return `${isNegative ? '-' : ''}$${Math.abs(value).toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        })}`;
    };

    const ReportRow = ({ title, value, margin, colorClass, valueClass }: { title: string, value: number, margin?: string, colorClass: string, valueClass: string }) => (
        <div className={`flex items-center justify-between p-4 bg-background rounded-md border-l-4 ${colorClass}`}>
            <div>
                <p className="font-semibold">{title}</p>
                {margin && <p className="text-sm text-muted-foreground">{margin}</p>}
            </div>
            <p className={`text-xl font-bold ${valueClass}`}>{formatCurrencyNegative(value)}</p>
        </div>
    );


    return (
        <Card className="rounded-[5px]">
            <CardHeader className="flex flex-row items-center justify-between">
                <div>
                    <CardTitle className="font-headline text-xl">
                        Estado de Resultados
                    </CardTitle>
                    <CardDescription>
                        Del 01 al 05 de Enero de 2026
                    </CardDescription>
                </div>
                 <div className="flex items-center gap-2">
                    <Button variant="outline">
                        <Download className="mr-2 h-4 w-4" />
                        Exportar
                    </Button>
                    <Button className="bg-primary hover:bg-primary/90">
                        <Printer className="mr-2 h-4 w-4" />
                        Imprimir
                    </Button>
                </div>
            </CardHeader>
            <CardContent className="space-y-4">
                <ReportRow title="Total Ingresos" value={data.totalIngresos} colorClass="border-green-500 bg-green-50/50" valueClass="text-green-600" />
                <ReportRow title="Costos de Ventas" value={data.costosVentas} colorClass="border-red-500 bg-red-50/50" valueClass="text-red-600" />
                <ReportRow title="Utilidad Bruta" value={utilidadBruta} margin={`Margen: ${margenBruto.toFixed(2)}%`} colorClass="border-blue-500 bg-blue-50/50" valueClass="text-blue-600" />
                <ReportRow title="Gastos Operacionales" value={data.gastosOperacionales} colorClass="border-orange-500 bg-orange-50/50" valueClass="text-orange-600" />
                <ReportRow title="Utilidad Operacional" value={utilidadOperacional} margin={`Margen: ${margenOperacional.toFixed(2)}%`} colorClass="border-blue-500 bg-blue-50/50" valueClass="text-blue-600" />
                
                <div className="flex items-center justify-between p-4 bg-green-600 text-white rounded-md">
                    <div>
                        <p className="font-bold text-lg">UTILIDAD NETA</p>
                        <p className="text-sm">Margen Neto: {margenNeto.toFixed(2)}%</p>
                    </div>
                    <p className="text-2xl font-bold">{formatCurrency(utilidadNeta)}</p>
                </div>
            </CardContent>
        </Card>
    )
}

export default function EstadosFinancierosPage() {
  const [activeTab, setActiveTab] = useState('balance');

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Estados Financieros
            </h1>
            <p className="text-sm text-muted-foreground">
              Reportes contables y análisis financiero
            </p>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-4xl space-y-6">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="grid w-full grid-cols-2 md:w-auto md:inline-flex">
              <TabsTrigger value="balance">Balance General</TabsTrigger>
              <TabsTrigger value="resultados">Estado de Resultados</TabsTrigger>
            </TabsList>
            <TabsContent value="balance" className='mt-6'>
              <BalanceGeneral />
            </TabsContent>
            <TabsContent value="resultados" className='mt-6'>
              <EstadoResultados />
            </TabsContent>
          </Tabs>
        </div>
      </main>
    </div>
  );
}
