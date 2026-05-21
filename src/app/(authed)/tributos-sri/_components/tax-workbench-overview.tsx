'use client';

import Link from 'next/link';
import { Plus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { TaxAccountSuggestion } from '../_lib/tributos-utils';
import { hierarchySuggestionMap } from '../_lib/tributos-utils';

type TaxWorkbenchOverviewProps = {
  missingTaxAccounts: TaxAccountSuggestion[];
  creatingAccounts: boolean;
  ivaRate: number;
  tasaIrBase: number;
  onCreateSuggestedTaxAccounts: () => void;
};

export function TaxWorkbenchOverview({
  missingTaxAccounts,
  creatingAccounts,
  ivaRate,
  tasaIrBase,
  onCreateSuggestedTaxAccounts,
}: TaxWorkbenchOverviewProps) {
  return (
    <>
      <Card className={missingTaxAccounts.length > 0 ? 'border-amber-200' : 'border-green-200'}>
        <CardHeader>
          <CardTitle className="text-base">Validación del plan de cuentas tributario</CardTitle>
          <CardDescription>
            Verifica si el plan actual ya tiene las cuentas mínimas para IVA, retenciones, renta, ISD e ICE.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {missingTaxAccounts.length > 0 ? (
            <>
              <div className="flex flex-wrap items-center gap-2 text-sm text-amber-700">
                <Badge variant="outline" className="border-amber-300 text-amber-700">
                  {missingTaxAccounts.length} cuentas faltantes
                </Badge>
                <span>
                  Si no las creas, los módulos tributarios seguirán calculando pero no podrán generar todos
                  los borradores contables.
                </span>
              </div>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {missingTaxAccounts.map((account) => (
                  <div key={account.key} className="rounded-md border border-amber-200 bg-amber-50/60 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-medium text-foreground">
                          {account.code} - {account.name}
                        </p>
                        <p className="mt-1 text-sm text-muted-foreground">{account.description}</p>
                      </div>
                      <Badge variant="outline">{account.type}</Badge>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      Naturaleza {account.naturaleza}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Grupo sugerido: {hierarchySuggestionMap[account.group].label}
                    </p>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button onClick={onCreateSuggestedTaxAccounts} disabled={creatingAccounts}>
                  <Plus className="mr-2 h-4 w-4" />
                  {creatingAccounts ? 'Creando cuentas...' : 'Crear cuentas sugeridas'}
                </Button>
                <Button variant="outline" asChild>
                  <Link href="/plan-de-cuentas">Abrir Plan de Cuentas</Link>
                </Button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-sm text-green-700">
              <Badge variant="outline" className="border-green-300 text-green-700">
                Plan tributario completo
              </Badge>
              <span>El plan de cuentas ya tiene la base mínima para operar los módulos tributarios.</span>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="border-blue-100 bg-blue-50/30">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Dónde quedó integrado</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>- Formulario 104: módulo fiscal con salida a borradores contables.</p>
            <p>- Anticipo IR: módulo fiscal con ciclo completo de 4 asientos.</p>
            <p>- ATS: registro transaccional y exportación lista para SRI.</p>
          </CardContent>
        </Card>
        <Card className="border-blue-100 bg-blue-50/30">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Parámetros activos</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">IVA</span>
              <Badge variant="outline">{ivaRate}%</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">IR sociedades</span>
              <Badge variant="outline">{tasaIrBase}%</Badge>
            </div>
          </CardContent>
        </Card>
        <Card className="border-blue-100 bg-blue-50/30">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Salida contable</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>Los módulos 104 y Anticipo IR guardan borradores reales en `Asientos`.</p>
            <p>ATS exporta TXT o CSV y deja resumen operativo del período.</p>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
