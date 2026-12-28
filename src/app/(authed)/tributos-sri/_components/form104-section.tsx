'use client';

import Link from 'next/link';
import type { Dispatch, SetStateAction } from 'react';
import { BookCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { calcularFormulario104 } from '@/lib/form104';
import type {
  IVAFormState,
  Monthly104SourceDetail,
  MonthlyIvaSummary,
} from '../_lib/tributos-utils';
import { formatMoney, monthOptions, parseNumber } from '../_lib/tributos-utils';
import { FieldNumber, MetricCard, RowValue } from './tributos-fields';
import { buildDimmXml, DIMM_CHECKLIST } from '@/lib/dimm-xml';

type Form104Result = ReturnType<typeof calcularFormulario104>;

type IvaResult = {
  ivaVentas: number;
  ivaCompras: number;
  ivaPagar: number;
  creditoAcumulado: number;
};

type Form104SectionProps = {
  ivaForm: IVAFormState;
  setIvaForm: Dispatch<SetStateAction<IVAFormState>>;
  ivaResult: IvaResult;
  form104Result: Form104Result;
  monthlyIvaSummary: MonthlyIvaSummary;
  monthly104SourceDetails: Monthly104SourceDetail[];
  loading104Data: boolean;
  saving104: boolean;
  saving104Declaration: boolean;
  companyId?: string;
  onLoadMonthlyIvaData: () => void;
  onSaveIvaDeclaration: () => void;
  onSaveIvaDrafts: () => void;
};

export function Form104Section({
  ivaForm,
  setIvaForm,
  ivaResult,
  form104Result,
  monthlyIvaSummary,
  monthly104SourceDetails,
  loading104Data,
  saving104,
  saving104Declaration,
  companyId,
  onLoadMonthlyIvaData,
  onSaveIvaDeclaration,
  onSaveIvaDrafts,
}: Form104SectionProps) {
  return (
    <Card className="overflow-hidden border-blue-100">
      <CardContent className="grid gap-4 px-0 pt-0 lg:grid-cols-2">
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="space-y-2">
              <Label>Mes</Label>
              <Select
                value={ivaForm.mes}
                onValueChange={(value) => setIvaForm((current) => ({ ...current, mes: value }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {monthOptions.map((month) => (
                    <SelectItem key={month} value={month}>
                      {month}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Año</Label>
              <Input
                type="number"
                value={ivaForm.anio}
                onChange={(event) =>
                  setIvaForm((current) => ({
                    ...current,
                    anio: parseNumber(event.target.value),
                  }))
                }
              />
            </div>
            <div className="space-y-2">
              <Label>Tarifa IVA %</Label>
              <Input
                type="number"
                step="0.01"
                value={ivaForm.tarifaIva}
                onChange={(event) =>
                  setIvaForm((current) => ({
                    ...current,
                    tarifaIva: parseNumber(event.target.value),
                  }))
                }
              />
            </div>
          </div>

          <Card className="border-blue-200 bg-blue-50/50">
            <CardContent className="flex flex-col gap-3 p-4 text-sm md:flex-row md:items-center md:justify-between">
              <div>
                <p className="font-medium text-blue-950">Datos automaticos del sistema</p>
                <p className="text-blue-800">
                  {loading104Data
                    ? 'Calculando compras, facturas y notas de credito...'
                    : `${monthlyIvaSummary.facturasCount} facturas, ${monthlyIvaSummary.comprasCount} compras y ${monthlyIvaSummary.notasCreditoCount} notas de credito cargadas.`}
                </p>
                {!loading104Data && (monthlyIvaSummary.facturasNoAutorizadas ?? 0) > 0 && (
                  <p className="mt-1 text-amber-800">
                    No se declaran {monthlyIvaSummary.facturasNoAutorizadas} factura(s) del mes sin autorizar por el SRI
                    (base USD {(monthlyIvaSummary.ventasNoAutorizadas ?? 0).toFixed(2)}): emítelas en Facturación si corresponden a este período.
                  </p>
                )}
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={onLoadMonthlyIvaData}
                disabled={loading104Data || !companyId}
              >
                {loading104Data ? 'Calculando...' : 'Recalcular desde sistema'}
              </Button>
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card className="border-blue-100">
              <CardHeader className="border-b border-blue-100 bg-blue-50/70 pb-3">
                <CardTitle className="text-base">Ventas del período</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <FieldNumber label="Ventas gravadas 15%" value={ivaForm.ventas15} disabled onChange={(value) => setIvaForm((current) => ({ ...current, ventas15: value }))} />
                <FieldNumber label="Ventas tarifa 0%" value={ivaForm.ventas0} disabled onChange={(value) => setIvaForm((current) => ({ ...current, ventas0: value }))} />
                <FieldNumber label="Exportaciones" value={ivaForm.exportaciones} onChange={(value) => setIvaForm((current) => ({ ...current, exportaciones: value }))} />
                <FieldNumber label="Notas de crédito emitidas" value={ivaForm.notasCreditoEmitidas} onChange={(value) => setIvaForm((current) => ({ ...current, notasCreditoEmitidas: value }))} />
              </CardContent>
            </Card>

            <Card className="border-blue-100">
              <CardHeader className="border-b border-blue-100 bg-blue-50/70 pb-3">
                <CardTitle className="text-base">Compras del período</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <FieldNumber label="Compras gravadas" value={ivaForm.compras15} disabled onChange={(value) => setIvaForm((current) => ({ ...current, compras15: value }))} />
                <FieldNumber label="Compras tarifa 0%" value={ivaForm.compras0} disabled onChange={(value) => setIvaForm((current) => ({ ...current, compras0: value }))} />
                <FieldNumber label="Notas de crédito recibidas" value={ivaForm.notasCreditoRecibidas} onChange={(value) => setIvaForm((current) => ({ ...current, notasCreditoRecibidas: value }))} />
                <FieldNumber label="605 Crédito mes anterior (adquisiciones)" value={ivaForm.creditoAnterior} onChange={(value) => setIvaForm((current) => ({ ...current, creditoAnterior: value }))} />
                <FieldNumber label="606 Crédito mes anterior (retenciones)" value={ivaForm.saldoRetencionesAnterior} onChange={(value) => setIvaForm((current) => ({ ...current, saldoRetencionesAnterior: value }))} />
                <FieldNumber label="609 Ret. IVA recibidas" value={ivaForm.retIvaRecibidas} onChange={(value) => setIvaForm((current) => ({ ...current, retIvaRecibidas: value }))} />
              </CardContent>
            </Card>

            <Card className="border-blue-100 md:col-span-2">
              <CardHeader className="border-b border-blue-100 bg-blue-50/70 pb-3">
                <CardTitle className="text-base">Liquidación y retenciones IVA efectuadas</CardTitle>
                <CardDescription>
                  483 arrastra el 485 del mes anterior. Las retenciones efectuadas salen de los
                  comprobantes autorizados; puedes corregirlas a mano.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid gap-4 md:grid-cols-2">
                  <FieldNumber label="483 Impuesto a liquidar mes anterior" value={ivaForm.impuestoLiquidarMesAnterior} onChange={(value) => setIvaForm((current) => ({ ...current, impuestoLiquidarMesAnterior: value }))} />
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={ivaForm.liquidarCredito}
                      onChange={(event) =>
                        setIvaForm((current) => ({ ...current, liquidarCredito: event.target.checked }))
                      }
                    />
                    Liquidar también el IVA de ventas a crédito este mes
                  </label>
                </div>
                <div className="grid gap-4 md:grid-cols-4">
                  <FieldNumber label="721 Retención 10%" value={ivaForm.retEfectuada10} onChange={(value) => setIvaForm((current) => ({ ...current, retEfectuada10: value }))} />
                  <FieldNumber label="723 Retención 20%" value={ivaForm.retEfectuada20} onChange={(value) => setIvaForm((current) => ({ ...current, retEfectuada20: value }))} />
                  <FieldNumber label="725 Retención 30%" value={ivaForm.retEfectuada30} onChange={(value) => setIvaForm((current) => ({ ...current, retEfectuada30: value }))} />
                  <FieldNumber label="727 Retención 50%" value={ivaForm.retEfectuada50} onChange={(value) => setIvaForm((current) => ({ ...current, retEfectuada50: value }))} />
                  <FieldNumber label="729 Retención 70%" value={ivaForm.retEfectuada70} onChange={(value) => setIvaForm((current) => ({ ...current, retEfectuada70: value }))} />
                  <FieldNumber label="731 Retención 100%" value={ivaForm.retEfectuada100} onChange={(value) => setIvaForm((current) => ({ ...current, retEfectuada100: value }))} />
                  <FieldNumber label="800 Devolución provisional" value={ivaForm.cas800} onChange={(value) => setIvaForm((current) => ({ ...current, cas800: value }))} />
                  <FieldNumber label="802 Ret. no pagadas sector público" value={ivaForm.cas802} onChange={(value) => setIvaForm((current) => ({ ...current, cas802: value }))} />
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <MetricCard label="IVA en ventas" value={formatMoney(ivaResult.ivaVentas)} />
            <MetricCard label="IVA en compras" value={formatMoney(ivaResult.ivaCompras)} />
            <MetricCard label="IVA a pagar" value={formatMoney(ivaResult.ivaPagar)} tone={ivaResult.ivaPagar > 0 ? 'danger' : 'neutral'} />
            <MetricCard label="Credito acumulado" value={formatMoney(ivaResult.creditoAcumulado)} tone={ivaResult.creditoAcumulado > 0 ? 'success' : 'neutral'} />
            <MetricCard label="Factor 563" value={`${(form104Result.compras.cas563 * 100).toFixed(2)}%`} />
            <MetricCard label="Casillero 902" value={formatMoney(form104Result.resumen.cas902)} tone={form104Result.resumen.cas902 > 0 ? 'danger' : 'neutral'} />
          </div>

          <Card className="overflow-hidden border-blue-100">
            <CardHeader className="border-b border-blue-100 bg-blue-50/70">
              <CardTitle className="text-base">Trazabilidad documental 104</CardTitle>
              <CardDescription>
                Compras, facturas y notas de credito que alimentan el IVA mensual.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-left">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Tipo</th>
                      <th className="px-3 py-2 font-semibold">Documento</th>
                      <th className="px-3 py-2 font-semibold">Tercero</th>
                      <th className="px-3 py-2 font-semibold">Fecha</th>
                      <th className="px-3 py-2 font-semibold">Base 15%</th>
                      <th className="px-3 py-2 font-semibold">Base 0%</th>
                      <th className="px-3 py-2 font-semibold">IVA</th>
                      <th className="px-3 py-2 font-semibold">Estado</th>
                      <th className="px-3 py-2 font-semibold">Ficha</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthly104SourceDetails.length > 0 ? (
                      monthly104SourceDetails.map((item) => (
                        <tr key={`${item.type}-${item.id}`} className="border-t">
                          <td className="px-3 py-2 capitalize">{item.type}</td>
                          <td className="px-3 py-2 font-medium">{item.document}</td>
                          <td className="px-3 py-2">{item.thirdParty}</td>
                          <td className="px-3 py-2">{item.date || '-'}</td>
                          <td className="px-3 py-2">{formatMoney(item.base15)}</td>
                          <td className="px-3 py-2">{formatMoney(item.base0)}</td>
                          <td className="px-3 py-2">{formatMoney(item.iva)}</td>
                          <td className="px-3 py-2">{item.status || '-'}</td>
                          <td className="px-3 py-2">
                            <Button asChild variant="outline" size="sm" className="rounded-[3px]">
                              <Link href={item.href}>Abrir</Link>
                            </Button>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={9} className="px-3 py-10 text-center text-muted-foreground">
                          Genera el IVA mensual para ver la trazabilidad por documento.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <Card className="border-blue-100">
            <CardHeader className="border-b border-blue-100 bg-blue-50/70 pb-3">
              <CardTitle className="text-base">Casilleros principales</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <RowValue label="111 Comprobantes emitidos" value={String(form104Result.ventas.cas111)} />
              <RowValue label="113 Comprobantes anulados" value={String(form104Result.ventas.cas113)} />
              <RowValue label="401 Ventas 15% bruto" value={formatMoney(form104Result.ventas.cas401)} />
              <RowValue label="411 Ventas 15% neto" value={formatMoney(form104Result.ventas.cas411)} />
              <RowValue label="419 Total ventas neto" value={formatMoney(form104Result.ventas.cas419)} />
              <RowValue label="429 Total impuesto generado" value={formatMoney(form104Result.ventas.cas429)} />
              <RowValue label="480 Ventas gravadas a contado (neto)" value={formatMoney(form104Result.ventas.cas480)} />
              <RowValue label="481 Ventas gravadas a credito (neto)" value={formatMoney(form104Result.ventas.cas481)} />
              <RowValue label="483 Impuesto a liquidar mes anterior" value={formatMoney(form104Result.ventas.cas483)} />
              <RowValue label="484 Impuesto a liquidar este mes" value={formatMoney(form104Result.ventas.cas484)} />
              <RowValue label="485 Impuesto a liquidar proximo mes" value={formatMoney(form104Result.ventas.cas485)} />
              <RowValue label="499 Total impuesto a liquidar este mes" value={formatMoney(form104Result.ventas.cas499)} />
              <RowValue label="500 Compras 15% bruto" value={formatMoney(form104Result.compras.cas500)} />
              <RowValue label="507 Compras 0% bruto" value={formatMoney(form104Result.compras.cas507)} />
              <RowValue label="517 Compras 0% neto" value={formatMoney(form104Result.compras.cas517)} />
              <RowValue label="529 IVA compras" value={formatMoney(form104Result.compras.cas529)} />
              <RowValue label="564 Credito tributario" value={formatMoney(form104Result.compras.cas564)} />
              <RowValue label="601 Impuesto causado" value={formatMoney(form104Result.resumen.cas601)} />
              <RowValue label="615 Credito proximo mes (adquisiciones)" value={formatMoney(form104Result.resumen.cas615)} />
              <RowValue label="617 Credito proximo mes (retenciones)" value={formatMoney(form104Result.resumen.cas617)} />
              <RowValue label="699 Total a pagar por percepcion" value={formatMoney(form104Result.resumen.cas699)} />
              <RowValue label="799 Total retenido IVA" value={formatMoney(form104Result.resumen.cas799)} />
              <RowValue label="801 Total a pagar por retencion" value={formatMoney(form104Result.resumen.cas801)} />
              <RowValue label="859 Total consolidado IVA" value={formatMoney(form104Result.resumen.cas859)} />
              <RowValue label="902 Total a pagar" value={formatMoney(form104Result.resumen.cas902)} />
            </CardContent>
          </Card>

          {(form104Result.validaciones.errores.length > 0 ||
            form104Result.validaciones.advertencias.length > 0) && (
            <Card className="border-amber-200 bg-amber-50/50">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Validacion SRI</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-amber-800">
                {form104Result.validaciones.errores.map((item) => (
                  <p key={`error-${item.casillero}`}>
                    Error {item.casillero}: {item.mensaje}
                  </p>
                ))}
                {form104Result.validaciones.advertencias.map((item) => (
                  <p key={`warning-${item.casillero}`}>
                    Aviso {item.casillero}: {item.mensaje}
                  </p>
                ))}
              </CardContent>
            </Card>
          )}

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={onSaveIvaDeclaration}
              disabled={saving104Declaration || !companyId}
            >
              <BookCheck className="mr-2 h-4 w-4" />
              {saving104Declaration ? 'Guardando...' : 'Generar declaracion 104'}
            </Button>
            <Button onClick={onSaveIvaDrafts} disabled={saving104 || !companyId}>
              <BookCheck className="mr-2 h-4 w-4" />
              {saving104 ? 'Guardando...' : 'Guardar borradores 104'}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const mes = monthOptions.indexOf(ivaForm.mes) + 1;
                const xml = buildDimmXml({ formulario: '104', anio: ivaForm.anio, mes, casilleros: form104Result as unknown as Record<string, unknown> });
                const url = URL.createObjectURL(new Blob([xml], { type: 'application/xml' }));
                const a = document.createElement('a');
                a.href = url;
                a.download = `formulario-104-${ivaForm.anio}-${String(mes).padStart(2, '0')}.xml`;
                a.click();
                URL.revokeObjectURL(url);
              }}
            >
              Descargar XML casilleros para SRI en Línea
            </Button>
            <Button variant="outline" asChild>
              <Link href="/asientos">Revisar en Asientos</Link>
            </Button>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            {DIMM_CHECKLIST.map((paso) => <li key={paso}>{paso}</li>)}
          </ol>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
