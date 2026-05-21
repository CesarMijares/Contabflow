'use client';

import Link from 'next/link';
import type { Dispatch, SetStateAction } from 'react';
import { Landmark } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { AnticipoIRState } from '../_lib/tributos-utils';
import { formatMoney } from '../_lib/tributos-utils';
import { FieldNumber, MetricCard, RowValue } from './tributos-fields';

export type AnticipoIRResult = {
  componenteActivos: number;
  componentePatrimonio: number;
  componenteIngresos: number;
  componenteCostos: number;
  anticipoBruto: number;
  anticipoNeto: number;
  cuota: number;
  impuestoCausado: number;
  saldoFinal: number;
};

type AnticipoIRSectionProps = {
  anticipoForm: AnticipoIRState;
  setAnticipoForm: Dispatch<SetStateAction<AnticipoIRState>>;
  anticipoResult: AnticipoIRResult;
  savingAnticipo: boolean;
  companyId?: string;
  onSaveDrafts: () => void;
};

export function AnticipoIRSection({
  anticipoForm,
  setAnticipoForm,
  anticipoResult,
  savingAnticipo,
  companyId,
  onSaveDrafts,
}: AnticipoIRSectionProps) {
  return (
    <Card className="overflow-hidden border-blue-100">
      <CardContent className="space-y-4 px-0 pt-0">
        <div className="grid gap-4 md:grid-cols-4">
          <FieldNumber label="Año fiscal" value={anticipoForm.anio} onChange={(value) => setAnticipoForm((current) => ({ ...current, anio: value }))} />
          <FieldNumber label="Activos" value={anticipoForm.activos} onChange={(value) => setAnticipoForm((current) => ({ ...current, activos: value }))} />
          <FieldNumber label="Patrimonio" value={anticipoForm.patrimonio} onChange={(value) => setAnticipoForm((current) => ({ ...current, patrimonio: value }))} />
          <FieldNumber label="Ingresos" value={anticipoForm.ingresos} onChange={(value) => setAnticipoForm((current) => ({ ...current, ingresos: value }))} />
          <FieldNumber label="Costos y gastos" value={anticipoForm.costos} onChange={(value) => setAnticipoForm((current) => ({ ...current, costos: value }))} />
          <FieldNumber label="Retenciones año anterior" value={anticipoForm.retencionesAnteriores} onChange={(value) => setAnticipoForm((current) => ({ ...current, retencionesAnteriores: value }))} />
          <FieldNumber label="Exoneraciones" value={anticipoForm.exoneraciones} onChange={(value) => setAnticipoForm((current) => ({ ...current, exoneraciones: value }))} />
          <FieldNumber label="Utilidad antes IR" value={anticipoForm.utilidadAntesIr} onChange={(value) => setAnticipoForm((current) => ({ ...current, utilidadAntesIr: value }))} />
          <FieldNumber label="Tasa IR %" value={anticipoForm.tasaIr} onChange={(value) => setAnticipoForm((current) => ({ ...current, tasaIr: value }))} />
        </div>

        <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-5">
          <MetricCard label="Anticipo bruto" value={formatMoney(anticipoResult.anticipoBruto)} />
          <MetricCard label="Anticipo neto" value={formatMoney(anticipoResult.anticipoNeto)} />
          <MetricCard label="Cuota julio" value={formatMoney(anticipoResult.cuota)} />
          <MetricCard label="Cuota septiembre" value={formatMoney(anticipoResult.cuota)} />
          <MetricCard label="IR causado" value={formatMoney(anticipoResult.impuestoCausado)} />
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="border-blue-100">
            <CardHeader className="border-b border-blue-100 bg-blue-50/70 pb-3">
              <CardTitle className="text-base">Desglose de la fórmula</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <RowValue label="0.2% Activos" value={formatMoney(anticipoResult.componenteActivos)} />
              <RowValue label="0.2% Patrimonio" value={formatMoney(anticipoResult.componentePatrimonio)} />
              <RowValue label="0.4% Ingresos" value={formatMoney(anticipoResult.componenteIngresos)} />
              <RowValue label="0.4% Costos" value={formatMoney(anticipoResult.componenteCostos)} />
              <RowValue label="(-) Retenciones anteriores" value={formatMoney(anticipoForm.retencionesAnteriores)} />
              <RowValue label="(-) Exoneraciones" value={formatMoney(anticipoForm.exoneraciones)} />
            </CardContent>
          </Card>

          <Card className="border-blue-100">
            <CardHeader className="border-b border-blue-100 bg-blue-50/70 pb-3">
              <CardTitle className="text-base">Liquidación final en abril</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <RowValue label="Impuesto causado" value={formatMoney(anticipoResult.impuestoCausado)} />
              <RowValue label="Anticipo acumulado" value={formatMoney(anticipoResult.anticipoNeto)} />
              <RowValue label="Retenciones aplicadas" value={formatMoney(anticipoForm.retencionesAnteriores)} />
              <RowValue
                label={anticipoResult.saldoFinal >= 0 ? 'Saldo a pagar' : 'Saldo a favor'}
                value={formatMoney(Math.abs(anticipoResult.saldoFinal))}
              />
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button onClick={onSaveDrafts} disabled={savingAnticipo || !companyId}>
            <Landmark className="mr-2 h-4 w-4" />
            {savingAnticipo ? 'Guardando...' : 'Guardar ciclo contable'}
          </Button>
          <Button variant="outline" asChild>
            <Link href="/asientos">Revisar borradores</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
