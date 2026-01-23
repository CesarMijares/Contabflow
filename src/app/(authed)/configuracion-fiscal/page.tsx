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
import { ReceiptText, Save, Percent } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export default function ConfiguracionFiscalPage() {
  const [ivaRate, setIvaRate] = useState('15');

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Configuración Fiscal
            </h1>
            <p className="text-sm text-muted-foreground">
              Define los parámetros de impuestos y obligaciones.
            </p>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-2xl space-y-8">
          <Card className="rounded-[5px]">
            <CardHeader className="flex-row items-center gap-3 space-y-0">
              <ReceiptText className="h-6 w-6" />
              <div>
                <CardTitle className="font-headline text-xl">
                  Impuestos
                </CardTitle>
                <CardDescription>
                  Configura los porcentajes de impuestos aplicables.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="flex flex-col gap-4 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <Label htmlFor="iva-rate" className="text-base font-semibold">
                    IVA (Impuesto al Valor Agregado)
                  </Label>
                  <p className="text-sm text-muted-foreground">
                    Establece el porcentaje de IVA para tus transacciones.
                  </p>
                </div>
                <div className="relative w-full sm:w-40">
                  <Input
                    id="iva-rate"
                    type="number"
                    value={ivaRate}
                    onChange={(e) => setIvaRate(e.target.value)}
                    className="pr-8 text-lg font-bold"
                  />
                  <Percent className="absolute right-2 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
                </div>
              </div>
            </CardContent>
            <CardFooter className="border-t px-6 py-4">
              <Button className="ml-auto rounded-[3px]">
                <Save className="mr-2 h-4 w-4" />
                Guardar Cambios
              </Button>
            </CardFooter>
          </Card>
          
          <Card className="rounded-[5px]">
            <CardHeader>
                <CardTitle>Otras Obligaciones</CardTitle>
                <CardDescription>
                  Define si eres un agente de retención o un contribuyente especial.
                </CardDescription>
            </CardHeader>
             <CardContent className="space-y-4">
                <div className="flex items-center justify-between rounded-lg border p-4">
                  <Label htmlFor="agente-retencion" className="flex flex-col gap-1">
                    <span>Agente de Retención</span>
                    <span className="font-normal leading-snug text-muted-foreground">
                      Indica si estás designado como agente de retención por el SRI.
                    </span>
                  </Label>
                  <Switch id="agente-retencion" />
                </div>
                 <div className="flex items-center justify-between rounded-lg border p-4">
                  <Label htmlFor="contribuyente-especial" className="flex flex-col gap-1">
                    <span>Contribuyente Especial</span>
                     <span className="font-normal leading-snug text-muted-foreground">
                      Indica si estás calificado como contribuyente especial.
                    </span>
                  </Label>
                  <Switch id="contribuyente-especial" />
                </div>
              </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
