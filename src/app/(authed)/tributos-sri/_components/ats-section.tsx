'use client';

import type { Dispatch, SetStateAction } from 'react';
import { BookCheck, Download, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { AtsTransaction } from '../_lib/tributos-utils';
import { formatMoney } from '../_lib/tributos-utils';
import { FieldNumber, FieldText, MetricCard } from './tributos-fields';

type AtsSummary = {
  compras: number;
  ventas: number;
  iva: number;
  retIr: number;
  retIva: number;
};

type AtsSectionProps = {
  atsDraft: Omit<AtsTransaction, 'id'>;
  setAtsDraft: Dispatch<SetStateAction<Omit<AtsTransaction, 'id'>>>;
  atsRows: AtsTransaction[];
  atsSummary: AtsSummary;
  loadingAtsData: boolean;
  companyId?: string;
  onAddRow: () => void;
  onLoadData: () => void;
  onExport: (format: 'csv' | 'txt') => void;
};

export function AtsSection({
  atsDraft,
  setAtsDraft,
  atsRows,
  atsSummary,
  loadingAtsData,
  companyId,
  onAddRow,
  onLoadData,
  onExport,
}: AtsSectionProps) {
  return (
    <Card className="overflow-hidden border-blue-100">
      <CardContent className="space-y-4 px-0 pt-0">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
          <div className="space-y-2">
            <Label>Tipo</Label>
            <Select
              value={atsDraft.tipo}
              onValueChange={(value: 'compra' | 'venta') =>
                setAtsDraft((current) => ({ ...current, tipo: value }))
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="compra">Compra</SelectItem>
                <SelectItem value="venta">Venta</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <FieldText label="RUC / CI" value={atsDraft.ruc} onChange={(value) => setAtsDraft((current) => ({ ...current, ruc: value }))} />
          <FieldText label="N.º comprobante" value={atsDraft.numero} onChange={(value) => setAtsDraft((current) => ({ ...current, numero: value }))} />
          <FieldNumber label="Base 15%" value={atsDraft.base15} onChange={(value) => setAtsDraft((current) => ({ ...current, base15: value }))} />
          <FieldNumber label="Base 0%" value={atsDraft.base0} onChange={(value) => setAtsDraft((current) => ({ ...current, base0: value }))} />
          <FieldNumber label="IVA" value={atsDraft.iva} onChange={(value) => setAtsDraft((current) => ({ ...current, iva: value }))} />
          <FieldNumber label="Ret. IR %" value={atsDraft.retIrPct} onChange={(value) => setAtsDraft((current) => ({ ...current, retIrPct: value }))} />
          <FieldNumber label="Ret. IVA %" value={atsDraft.retIvaPct} onChange={(value) => setAtsDraft((current) => ({ ...current, retIvaPct: value }))} />
          <FieldText label="Comprobante" value={atsDraft.comprobante} onChange={(value) => setAtsDraft((current) => ({ ...current, comprobante: value }))} />
          <FieldText label="Sustento tributario" value={atsDraft.sustento} onChange={(value) => setAtsDraft((current) => ({ ...current, sustento: value }))} />
        </div>

        <div className="flex flex-wrap gap-2">
          <Button onClick={onAddRow}>
            <Plus className="mr-2 h-4 w-4" />
            Agregar transacción
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={onLoadData}
            disabled={loadingAtsData || !companyId}
          >
            <BookCheck className="mr-2 h-4 w-4" />
            {loadingAtsData ? 'Cargando...' : 'Cargar desde sistema'}
          </Button>
          <Button variant="outline" onClick={() => onExport('csv')}>
            <Download className="mr-2 h-4 w-4" />
            Exportar CSV
          </Button>
          <Button variant="outline" onClick={() => onExport('txt')}>
            <Download className="mr-2 h-4 w-4" />
            Exportar TXT
          </Button>
        </div>

        <div className="grid gap-4 md:grid-cols-5">
          <MetricCard label="Compras" value={formatMoney(atsSummary.compras)} />
          <MetricCard label="Ventas" value={formatMoney(atsSummary.ventas)} />
          <MetricCard label="IVA" value={formatMoney(atsSummary.iva)} />
          <MetricCard label="Ret. IR" value={formatMoney(atsSummary.retIr)} />
          <MetricCard label="Ret. IVA" value={formatMoney(atsSummary.retIva)} />
        </div>

        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left">
              <tr>
                <th className="px-3 py-2 font-semibold">Tipo</th>
                <th className="px-3 py-2 font-semibold">RUC</th>
                <th className="px-3 py-2 font-semibold">Comprobante</th>
                <th className="px-3 py-2 font-semibold">Base 15%</th>
                <th className="px-3 py-2 font-semibold">IVA</th>
                <th className="px-3 py-2 font-semibold">Ret. IR %</th>
                <th className="px-3 py-2 font-semibold">Ret. IVA %</th>
                <th className="px-3 py-2 font-semibold">Sustento</th>
              </tr>
            </thead>
            <tbody>
              {atsRows.length > 0 ? (
                atsRows.map((row) => (
                  <tr key={row.id} className="border-t">
                    <td className="px-3 py-2 capitalize">{row.tipo}</td>
                    <td className="px-3 py-2 font-mono">{row.ruc}</td>
                    <td className="px-3 py-2">{row.numero}</td>
                    <td className="px-3 py-2">{formatMoney(row.base15)}</td>
                    <td className="px-3 py-2">{formatMoney(row.iva)}</td>
                    <td className="px-3 py-2">{row.retIrPct.toFixed(2)}%</td>
                    <td className="px-3 py-2">{row.retIvaPct.toFixed(2)}%</td>
                    <td className="px-3 py-2">{row.sustento}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8} className="px-3 py-10 text-center text-muted-foreground">
                    Aún no has registrado transacciones ATS en este módulo.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
