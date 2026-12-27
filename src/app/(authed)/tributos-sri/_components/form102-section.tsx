'use client';

import type { Dispatch, SetStateAction } from 'react';
import { BookCheck, Download } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { Form102Result } from '@/lib/form102';
import type { Form102SourceDetail, Form102State } from '../_lib/tributos-utils';
import { formatMoney } from '../_lib/tributos-utils';
import { FieldBoolean, FieldNumber, MetricCard, RowValue } from './tributos-fields';

type Form102SectionProps = {
  form102: Form102State;
  setForm102: Dispatch<SetStateAction<Form102State>>;
  form102Result: Form102Result | null;
  form102SourceDetails: Form102SourceDetail[];
  hasSavedForm102: boolean;
  canExportForm102: boolean;
  loading102: boolean;
  saving102: boolean;
  companyId?: string;
  onGenerate: (save?: boolean) => void;
  onExport: () => void;
};

export function Form102Section({
  form102,
  setForm102,
  form102Result,
  form102SourceDetails,
  hasSavedForm102,
  canExportForm102,
  loading102,
  saving102,
  companyId,
  onGenerate,
  onExport,
}: Form102SectionProps) {
  return (
    <Card className="overflow-hidden border-blue-100">
      <CardContent className="space-y-4 px-0 pt-0">
        <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-4">
          <FieldNumber label="Año fiscal" value={form102.anio} onChange={(value) => setForm102((current) => ({ ...current, anio: value }))} />
          <FieldNumber label="Gastos personales" value={form102.gastosPersonales} onChange={(value) => setForm102((current) => ({ ...current, gastosPersonales: value }))} />
          <FieldNumber label="Rebaja manual GP" value={form102.rebajaGastosPersonalesManual} onChange={(value) => setForm102((current) => ({ ...current, rebajaGastosPersonalesManual: value }))} />
          <FieldNumber label="Ingresos relación dependencia" value={form102.ingresosRelacionDependencia} onChange={(value) => setForm102((current) => ({ ...current, ingresosRelacionDependencia: value }))} />
          <FieldNumber label="Otros ingresos no registrados" value={form102.ingresosNoRegistrados} onChange={(value) => setForm102((current) => ({ ...current, ingresosNoRegistrados: value }))} />
          <FieldNumber label="Ingresos exentos" value={form102.ingresosExentos} onChange={(value) => setForm102((current) => ({ ...current, ingresosExentos: value }))} />
          <FieldNumber label="Deducciones adicionales" value={form102.deduccionesAdicionales} onChange={(value) => setForm102((current) => ({ ...current, deduccionesAdicionales: value }))} />
          <FieldNumber label="Anticipo pagado" value={form102.anticipoPagado} onChange={(value) => setForm102((current) => ({ ...current, anticipoPagado: value }))} />
          <FieldNumber label="Retenciones en la fuente" value={form102.retencionesFuente} onChange={(value) => setForm102((current) => ({ ...current, retencionesFuente: value }))} />
          <FieldNumber label="Retenciones relación dependencia" value={form102.retencionesRelacionDependencia} onChange={(value) => setForm102((current) => ({ ...current, retencionesRelacionDependencia: value }))} />
          <FieldNumber label="Crédito años anteriores" value={form102.creditoTributarioAniosAnteriores} onChange={(value) => setForm102((current) => ({ ...current, creditoTributarioAniosAnteriores: value }))} />
          <FieldNumber label="Crédito ISD" value={form102.creditoISD} onChange={(value) => setForm102((current) => ({ ...current, creditoISD: value }))} />
          <FieldNumber label="RIMPE" value={form102.rimpe} onChange={(value) => setForm102((current) => ({ ...current, rimpe: value }))} />
          <FieldNumber label="Impuesto único" value={form102.impuestoUnico} onChange={(value) => setForm102((current) => ({ ...current, impuestoUnico: value }))} />
          <FieldNumber label="Aportes IESS relación dependencia (751)" value={form102.aportesIessRelacionDependencia} onChange={(value) => setForm102((current) => ({ ...current, aportesIessRelacionDependencia: value }))} />
          <FieldNumber label="No deducibles exterior (707)" value={form102.gastosNoDeduciblesExterior} onChange={(value) => setForm102((current) => ({ ...current, gastosNoDeduciblesExterior: value }))} />
          <FieldNumber label="Otras deducciones/exoneraciones (795)" value={form102.otrasDeduccionesExoneraciones} onChange={(value) => setForm102((current) => ({ ...current, otrasDeduccionesExoneraciones: value }))} />
          <FieldNumber label="Exoneración (110)" value={form102.exoneracion} onChange={(value) => setForm102((current) => ({ ...current, exoneracion: value }))} />
          <FieldNumber label="Pago previo (890)" value={form102.pagoPrevio} onChange={(value) => setForm102((current) => ({ ...current, pagoPrevio: value }))} />
          <FieldNumber label="Interés por mora (903)" value={form102.interesMora} onChange={(value) => setForm102((current) => ({ ...current, interesMora: value }))} />
          <FieldNumber label="Multa (904)" value={form102.multa} onChange={(value) => setForm102((current) => ({ ...current, multa: value }))} />
        </div>

        <Card className="border-blue-100">
          <CardHeader className="border-b border-blue-100 bg-blue-50/70 pb-3">
            <CardTitle className="text-base">Rebaja de gastos personales 828</CardTitle>
            <CardDescription>
              Calcula 18% del menor valor entre gastos personales y el límite por cargas familiares.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-3 xl:grid-cols-4">
            <FieldNumber label="Canasta básica familiar" value={form102.canastaBasicaFamiliar} onChange={(value) => setForm102((current) => ({ ...current, canastaBasicaFamiliar: value }))} />
            <FieldNumber label="Cargas familiares" value={form102.cargasFamiliares} onChange={(value) => setForm102((current) => ({ ...current, cargasFamiliares: value }))} />
            <FieldNumber label="Vivienda" value={form102.gastosPersonalesVivienda} onChange={(value) => setForm102((current) => ({ ...current, gastosPersonalesVivienda: value }))} />
            <FieldNumber label="Salud" value={form102.gastosPersonalesSalud} onChange={(value) => setForm102((current) => ({ ...current, gastosPersonalesSalud: value }))} />
            <FieldNumber label="Educación, arte y cultura" value={form102.gastosPersonalesEducacion} onChange={(value) => setForm102((current) => ({ ...current, gastosPersonalesEducacion: value }))} />
            <FieldNumber label="Alimentación" value={form102.gastosPersonalesAlimentacion} onChange={(value) => setForm102((current) => ({ ...current, gastosPersonalesAlimentacion: value }))} />
            <FieldNumber label="Vestimenta" value={form102.gastosPersonalesVestimenta} onChange={(value) => setForm102((current) => ({ ...current, gastosPersonalesVestimenta: value }))} />
            <FieldNumber label="Turismo" value={form102.gastosPersonalesTurismo} onChange={(value) => setForm102((current) => ({ ...current, gastosPersonalesTurismo: value }))} />
            <FieldBoolean label="Carga con discapacidad/enfermedad" checked={form102.aplicaDiscapacidadEnfermedad} onChange={(value) => setForm102((current) => ({ ...current, aplicaDiscapacidadEnfermedad: value }))} />
            <FieldBoolean label="Aplica a título personal" checked={form102.aplicaTituloPersonalDiscapacidadEnfermedad} onChange={(value) => setForm102((current) => ({ ...current, aplicaTituloPersonalDiscapacidadEnfermedad: value }))} />
            <FieldBoolean label="Régimen Galápagos" checked={form102.aplicaGalapagos} onChange={(value) => setForm102((current) => ({ ...current, aplicaGalapagos: value }))} />
          </CardContent>
        </Card>

        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => onGenerate(false)} disabled={loading102 || saving102 || !companyId}>
            <BookCheck className="mr-2 h-4 w-4" />
            {loading102 ? 'Calculando...' : 'Generar desde contabilidad'}
          </Button>
          <Button type="button" variant="outline" onClick={() => onGenerate(true)} disabled={loading102 || saving102 || !companyId}>
            <BookCheck className="mr-2 h-4 w-4" />
            {saving102 ? 'Guardando...' : 'Guardar declaración 102'}
          </Button>
          <Button
            type="button"
            variant={canExportForm102 ? 'default' : 'outline'}
            onClick={onExport}
            disabled={!canExportForm102}
            className={canExportForm102 ? 'bg-[#107c41] text-white hover:bg-[#0b6a35]' : ''}
          >
            <Download className="mr-2 h-4 w-4" />
            Exportar Excel 102
          </Button>
        </div>

        <div
          className={
            hasSavedForm102
              ? 'rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800'
              : 'rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800'
          }
        >
          {hasSavedForm102
            ? `Declaración 102 ${form102.anio} guardada. El Excel se exportará con hoja resumen, trazabilidad y validación de casilleros.`
            : `No existe una declaración 102 guardada para ${form102.anio}. Guarda la declaración para habilitar la exportación Excel.`}
        </div>

        {form102Result ? (
          <>
            <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-5">
              <MetricCard label="Base imponible 832" value={formatMoney(form102Result.resumen.baseImponible)} />
              <MetricCard label="IR causado 839" value={formatMoney(form102Result.resumen.impuestoCausado)} />
              <MetricCard label="Rebaja GP 828" value={formatMoney(form102Result.resumen.rebajaGastosPersonales)} />
              <MetricCard label="Límite GP" value={formatMoney(form102Result.resumen.limiteGastosPersonales)} />
              <MetricCard label="GP aplicado" value={formatMoney(form102Result.resumen.gastosPersonalesAplicados)} />
              <MetricCard label="IR a pagar 868" value={formatMoney(form102Result.resumen.impuestoRentaPagar)} tone={form102Result.resumen.impuestoRentaPagar > 0 ? 'danger' : 'neutral'} />
              <MetricCard label="Saldo a favor 869" value={formatMoney(form102Result.resumen.saldoFavorContribuyente)} tone={form102Result.resumen.saldoFavorContribuyente > 0 ? 'success' : 'neutral'} />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="border-blue-100">
                <CardHeader className="border-b border-blue-100 bg-blue-50/70 pb-3">
                  <CardTitle className="text-base">Casilleros principales 102</CardTitle>
                  <CardDescription>Balance, resultados y liquidación anual.</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-2 text-sm md:grid-cols-2">
                  {[
                    ['349 Activo corriente', '349'],
                    ['439 Activo no corriente', '439'],
                    ['499 Total activos', '499'],
                    ['539 Pasivo corriente', '539'],
                    ['599 Total pasivos', '599'],
                    ['698 Patrimonio', '698'],
                    ['699 Pasivo + patrimonio', '699'],
                    ['6999 Total ingresos', '6999'],
                    ['751 Aportes IESS relación dependencia', '751'],
                    ['741 Sueldos relación dependencia', '741'],
                    ['759 Renta relación dependencia', '759'],
                    ['7999 Total costos y gastos', '7999'],
                    ['767 Cargas familiares', '767'],
                    ['773 Educación, arte y cultura', '773'],
                    ['774 Salud', '774'],
                    ['775 Alimentación', '775'],
                    ['776 Vivienda', '776'],
                    ['777 Vestimenta', '777'],
                    ['796 Turismo', '796'],
                    ['797 Total gastos personales', '797'],
                    ['832 Base imponible', '832'],
                    ['839 IR causado', '839'],
                    ['845 Retenciones fuente', '845'],
                    ['850 Crédito años anteriores', '850'],
                    ['902 Total a pagar', '902'],
                  ].map(([label, code]) => (
                    <RowValue key={code} label={label} value={formatMoney(form102Result.casilleros[code] ?? 0)} />
                  ))}
                </CardContent>
              </Card>

              <Card className="border-blue-100">
                <CardHeader className="border-b border-blue-100 bg-blue-50/70 pb-3">
                  <CardTitle className="text-base">Validación tributaria</CardTitle>
                  <CardDescription>Tabla usada: {form102Result.taxTableYear}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {form102Result.validaciones.errores.length === 0 &&
                  form102Result.validaciones.advertencias.length === 0 ? (
                    <p className="text-green-700">Sin observaciones críticas para el cálculo automático.</p>
                  ) : (
                    <>
                      {form102Result.validaciones.errores.map((item) => (
                        <p key={`102-error-${item}`} className="text-red-700">{item}</p>
                      ))}
                      {form102Result.validaciones.advertencias.map((item) => (
                        <p key={`102-warning-${item}`} className="text-amber-700">{item}</p>
                      ))}
                    </>
                  )}
                </CardContent>
              </Card>
            </div>

            <Card className="overflow-hidden border-blue-100">
              <CardHeader className="border-b border-blue-100 bg-blue-50/70">
                <CardTitle className="text-base">Trazabilidad contable 102</CardTitle>
                <CardDescription>Cuentas, ajustes y casilleros alimentados por el Formulario 102.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-left">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Cuenta</th>
                        <th className="px-3 py-2 font-semibold">Nombre</th>
                        <th className="px-3 py-2 font-semibold">Destino</th>
                        <th className="px-3 py-2 font-semibold">Casilleros</th>
                        <th className="px-3 py-2 font-semibold">Asientos</th>
                        <th className="px-3 py-2 font-semibold">Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {form102SourceDetails.length > 0 ? (
                        form102SourceDetails.map((item, index) => (
                          <tr key={`${item.target}-${item.code}-${index}`} className="border-t">
                            <td className="px-3 py-2 font-mono">{item.code}</td>
                            <td className="px-3 py-2">{item.name}</td>
                            <td className="px-3 py-2">
                              <div className="font-medium">{item.targetLabel || item.target}</div>
                              <div className="text-xs text-muted-foreground">
                                {item.sourceKind === 'manual' ? 'Ajuste manual' : item.financialGroup}
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              {(item.casilleros ?? []).length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {(item.casilleros ?? []).map((casillero) => (
                                    <Badge key={`${item.target}-${item.code}-${casillero}`} variant="outline">
                                      {casillero}
                                    </Badge>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-xs text-muted-foreground">
                              {(item.entryIds ?? []).length > 0
                                ? `${item.entryIds?.length ?? 0} asiento(s), ${item.lineCount ?? 0} linea(s)`
                                : 'Manual'}
                            </td>
                            <td className="px-3 py-2 text-right font-medium">{formatMoney(item.amount)}</td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={6} className="px-3 py-10 text-center text-muted-foreground">
                            Genera el formulario para ver la trazabilidad por cuenta.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </>
        ) : (
          <Card className="border-dashed">
            <CardContent className="p-6 text-sm text-muted-foreground">
              El cálculo tomará los asientos publicados del año fiscal, clasificará cuentas por grupo financiero y aplicará la tabla progresiva SRI configurada para el año.
            </CardContent>
          </Card>
        )}
      </CardContent>
    </Card>
  );
}
