'use client';

import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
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
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';

type SriFormKey =
  | 'f104a'
  | 'f103'
  | 'f107'
  | 'f101'
  | 'f102'
  | 'f102a'
  | 'f105'
  | 'f106'
  | 'f108'
  | 'rdep';

type SriFormCategory =
  | 'Declaraciones IVA'
  | 'Retenciones'
  | 'Impuesto a la Renta'
  | 'Otros Impuestos'
  | 'Anexos';

type SriFieldOption = {
  label: string;
  value: string;
};

type SriField = {
  key: string;
  label: string;
  type: 'number' | 'text' | 'select';
  defaultValue: number | string;
  description?: string;
  options?: SriFieldOption[];
};

type SriSummaryMetric = {
  label: string;
  value: string;
  tone?: 'neutral' | 'success' | 'danger';
};

type SriFormDefinition = {
  key: SriFormKey;
  code: string;
  title: string;
  subtitle: string;
  frequency: 'Mensual' | 'Semestral' | 'Anual';
  category: SriFormCategory;
  fields: SriField[];
  guide: string[];
  summary: (values: Record<string, number | string>) => SriSummaryMetric[];
};

type SriStoredForm = {
  values?: Record<string, number | string>;
};

type SriWorkbenchResponse = {
  exists?: boolean;
  form?: SriStoredForm | null;
};

type WorkbenchStatus = {
  tone: 'neutral' | 'success' | 'warning' | 'danger';
  message: string;
};

type OperationalFormDefinition = {
  key: string;
  code: string;
  title: string;
  subtitle: string;
  frequency: string;
  category: 'Módulos operativos';
  content: ReactNode;
  /** Códigos de formularios manuales que este módulo reemplaza (se ocultan de la lista). */
  replaces?: string[];
};

const monthOptions = [
  { label: 'Enero', value: 'enero' },
  { label: 'Febrero', value: 'febrero' },
  { label: 'Marzo', value: 'marzo' },
  { label: 'Abril', value: 'abril' },
  { label: 'Mayo', value: 'mayo' },
  { label: 'Junio', value: 'junio' },
  { label: 'Julio', value: 'julio' },
  { label: 'Agosto', value: 'agosto' },
  { label: 'Septiembre', value: 'septiembre' },
  { label: 'Octubre', value: 'octubre' },
  { label: 'Noviembre', value: 'noviembre' },
  { label: 'Diciembre', value: 'diciembre' },
];

const toNumber = (value: number | string | undefined) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatMoney = (value: number) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
  }).format(value);

const formatPlain = (value: number) =>
  new Intl.NumberFormat('es-EC', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);

const positiveTone = (value: number): 'neutral' | 'success' | 'danger' =>
  value > 0 ? 'success' : value < 0 ? 'danger' : 'neutral';

const formDefinitions: SriFormDefinition[] = [
  {
    key: 'f104a',
    code: '104A',
    title: 'IVA Semestral',
    subtitle: 'Personas naturales no obligadas a llevar contabilidad.',
    frequency: 'Semestral',
    category: 'Declaraciones IVA',
    fields: [
      { key: 'ruc', label: 'RUC', type: 'text', defaultValue: '' },
      {
        key: 'semestre',
        label: 'Semestre',
        type: 'select',
        defaultValue: '1',
        options: [
          { label: '1er semestre', value: '1' },
          { label: '2do semestre', value: '2' },
        ],
      },
      { key: 'anio', label: 'Año', type: 'number', defaultValue: new Date().getFullYear() },
      { key: 'tarifaIva', label: 'Tarifa IVA %', type: 'number', defaultValue: 15 },
      { key: 'ventas15', label: 'Ventas tarifa 15%', type: 'number', defaultValue: 0 },
      { key: 'ventas0', label: 'Ventas tarifa 0%', type: 'number', defaultValue: 0 },
      { key: 'notasCredito', label: 'Notas de crédito emitidas 15%', type: 'number', defaultValue: 0 },
      { key: 'compras15', label: 'Compras gravadas 15%', type: 'number', defaultValue: 0 },
      { key: 'notasCreditoRecibidas', label: 'Notas de crédito recibidas 15%', type: 'number', defaultValue: 0 },
      { key: 'retIvaRecibidas', label: 'Retenciones IVA recibidas', type: 'number', defaultValue: 0 },
    ],
    guide: [
      'Úsalo para contribuyentes semestrales. El período es enero-junio o julio-diciembre.',
      'Las notas de crédito reducen la base antes de calcular el impuesto.',
      'Las retenciones de IVA recibidas reducen el valor a pagar.',
    ],
    summary: (values) => {
      const tasa = toNumber(values.tarifaIva) / 100;
      const baseVentas = Math.max(toNumber(values.ventas15) - toNumber(values.notasCredito), 0);
      const baseCompras = Math.max(
        toNumber(values.compras15) - toNumber(values.notasCreditoRecibidas),
        0
      );
      const ivaVentas = baseVentas * tasa;
      const ivaCompras = baseCompras * tasa;
      const saldo = ivaVentas - ivaCompras - toNumber(values.retIvaRecibidas);
      return [
        { label: 'IVA ventas', value: formatMoney(ivaVentas) },
        { label: 'IVA compras', value: formatMoney(ivaCompras) },
        {
          label: saldo >= 0 ? 'IVA a pagar' : 'Crédito acumulado',
          value: formatMoney(Math.abs(saldo)),
          tone: positiveTone(saldo >= 0 ? saldo : -saldo),
        },
      ];
    },
  },
  {
    key: 'f103',
    code: '103',
    title: 'Retenciones en la Fuente IR',
    subtitle: 'Declaración mensual del agente de retención.',
    frequency: 'Mensual',
    category: 'Retenciones',
    fields: [
      { key: 'ruc', label: 'RUC agente', type: 'text', defaultValue: '' },
      { key: 'anio', label: 'Año', type: 'number', defaultValue: new Date().getFullYear() },
      {
        key: 'mes',
        label: 'Mes',
        type: 'select',
        defaultValue: monthOptions[new Date().getMonth()]?.value ?? 'enero',
        options: monthOptions,
      },
      { key: 'baseHonorarios', label: 'Base honorarios profesionales', type: 'number', defaultValue: 0 },
      { key: 'baseServicios', label: 'Base servicios generales', type: 'number', defaultValue: 0 },
      { key: 'baseArriendo', label: 'Base arrendamientos', type: 'number', defaultValue: 0 },
      { key: 'baseBienes', label: 'Base compra de bienes', type: 'number', defaultValue: 0 },
      { key: 'baseOtros', label: 'Base otros conceptos', type: 'number', defaultValue: 0 },
    ],
    guide: [
      'Registra las bases imponibles retenidas durante el mes.',
      'El cálculo usa porcentajes referenciales comunes: 10%, 2%, 8%, 1.75% y 2%.',
      'Si manejas porcentajes distintos, ajusta las bases en tu control operativo antes de guardar.',
    ],
    summary: (values) => {
      const retHonorarios = toNumber(values.baseHonorarios) * 0.1;
      const retServicios = toNumber(values.baseServicios) * 0.02;
      const retArriendo = toNumber(values.baseArriendo) * 0.08;
      const retBienes = toNumber(values.baseBienes) * 0.0175;
      const retOtros = toNumber(values.baseOtros) * 0.02;
      const totalBase =
        toNumber(values.baseHonorarios) +
        toNumber(values.baseServicios) +
        toNumber(values.baseArriendo) +
        toNumber(values.baseBienes) +
        toNumber(values.baseOtros);
      const totalRet =
        retHonorarios + retServicios + retArriendo + retBienes + retOtros;

      return [
        { label: 'Base total', value: formatMoney(totalBase) },
        { label: 'Retención total', value: formatMoney(totalRet), tone: 'danger' },
        {
          label: 'Comprobante sugerido',
          value: `H ${formatPlain(retHonorarios)} | S ${formatPlain(retServicios)}`,
        },
      ];
    },
  },
  {
    key: 'f107',
    code: '107',
    title: 'Comprobante 107',
    subtitle: 'Relación de dependencia anual por empleado.',
    frequency: 'Anual',
    category: 'Retenciones',
    fields: [
      { key: 'empleado', label: 'Empleado', type: 'text', defaultValue: '' },
      { key: 'identificacion', label: 'Cédula o RUC', type: 'text', defaultValue: '' },
      { key: 'anio', label: 'Año', type: 'number', defaultValue: new Date().getFullYear() },
      { key: 'ingresos', label: 'Ingresos relación dependencia', type: 'number', defaultValue: 0 },
      { key: 'aporteIess', label: 'Aporte personal IESS', type: 'number', defaultValue: 0 },
      { key: 'gastosPersonales', label: 'Gastos personales proyectados', type: 'number', defaultValue: 0 },
      { key: 'impuestoRetenido', label: 'Impuesto retenido', type: 'number', defaultValue: 0 },
    ],
    guide: [
      'Este formulario resume ingresos, aportes y retenciones del empleado.',
      'Úsalo como control interno antes de consolidar el RDEP.',
    ],
    summary: (values) => {
      const base =
        toNumber(values.ingresos) -
        toNumber(values.aporteIess) -
        toNumber(values.gastosPersonales);
      return [
        { label: 'Base proyectada', value: formatMoney(Math.max(base, 0)) },
        {
          label: 'Impuesto retenido',
          value: formatMoney(toNumber(values.impuestoRetenido)),
          tone: 'danger',
        },
      ];
    },
  },
  {
    key: 'f101',
    code: '101',
    title: 'IR Sociedades',
    subtitle: 'Declaración anual de impuesto a la renta para sociedades.',
    frequency: 'Anual',
    category: 'Impuesto a la Renta',
    fields: [
      { key: 'ruc', label: 'RUC', type: 'text', defaultValue: '' },
      { key: 'anio', label: 'Año fiscal', type: 'number', defaultValue: new Date().getFullYear() - 1 },
      { key: 'tasa', label: 'Tasa IR %', type: 'number', defaultValue: 25 },
      { key: 'ventasLocales', label: 'Ventas netas locales', type: 'number', defaultValue: 0 },
      { key: 'exportaciones', label: 'Exportaciones', type: 'number', defaultValue: 0 },
      { key: 'otrosIngresos', label: 'Otros ingresos gravados', type: 'number', defaultValue: 0 },
      { key: 'costoVentas', label: 'Costo de ventas', type: 'number', defaultValue: 0 },
      { key: 'gastosOperacionales', label: 'Gastos operacionales', type: 'number', defaultValue: 0 },
      { key: 'gastosFinancieros', label: 'Gastos financieros', type: 'number', defaultValue: 0 },
      { key: 'gastosNoDeducibles', label: 'Gastos no deducibles', type: 'number', defaultValue: 0 },
      { key: 'anticipoPagado', label: 'Anticipo IR pagado', type: 'number', defaultValue: 0 },
      { key: 'retencionesRecibidas', label: 'Retenciones recibidas', type: 'number', defaultValue: 0 },
    ],
    guide: [
      'El formulario separa ingresos, costos y gastos antes de liquidar el impuesto.',
      'Los gastos no deducibles se suman nuevamente a la base imponible.',
      'El saldo final se compensa con anticipos y retenciones.',
    ],
    summary: (values) => {
      const ingresos =
        toNumber(values.ventasLocales) +
        toNumber(values.exportaciones) +
        toNumber(values.otrosIngresos);
      const deducibles =
        toNumber(values.costoVentas) +
        toNumber(values.gastosOperacionales) +
        toNumber(values.gastosFinancieros);
      const utilidad = ingresos - deducibles;
      const base = Math.max(utilidad + toNumber(values.gastosNoDeducibles), 0);
      const causado = base * (toNumber(values.tasa) / 100);
      const saldo =
        causado -
        toNumber(values.anticipoPagado) -
        toNumber(values.retencionesRecibidas);

      return [
        { label: 'Base imponible', value: formatMoney(base) },
        { label: 'IR causado', value: formatMoney(causado), tone: 'danger' },
        {
          label: saldo >= 0 ? 'Saldo a pagar' : 'Crédito tributario',
          value: formatMoney(Math.abs(saldo)),
          tone: saldo >= 0 ? 'danger' : 'success',
        },
      ];
    },
  },
  {
    key: 'f102',
    code: '102',
    title: 'IR Persona Natural Obligada',
    subtitle: 'Persona natural obligada a llevar contabilidad.',
    frequency: 'Anual',
    category: 'Impuesto a la Renta',
    fields: [
      { key: 'ruc', label: 'RUC', type: 'text', defaultValue: '' },
      { key: 'anio', label: 'Año fiscal', type: 'number', defaultValue: new Date().getFullYear() - 1 },
      { key: 'ingresosActividad', label: 'Ingresos actividad empresarial', type: 'number', defaultValue: 0 },
      { key: 'ingresosServicios', label: 'Ingresos por servicios', type: 'number', defaultValue: 0 },
      { key: 'ingresosArriendos', label: 'Ingresos por arrendamientos', type: 'number', defaultValue: 0 },
      { key: 'otrosIngresos', label: 'Otros ingresos', type: 'number', defaultValue: 0 },
      { key: 'costosGastos', label: 'Costos y gastos deducibles', type: 'number', defaultValue: 0 },
      { key: 'gastosPersonales', label: 'Gastos personales', type: 'number', defaultValue: 0 },
      { key: 'impuestoCausado', label: 'Impuesto causado', type: 'number', defaultValue: 0 },
      { key: 'anticipoPagado', label: 'Anticipo pagado', type: 'number', defaultValue: 0 },
      { key: 'retencionesRecibidas', label: 'Retenciones recibidas', type: 'number', defaultValue: 0 },
    ],
    guide: [
      'Aquí controlas la base imponible antes de cargar el impuesto causado final.',
      'El impuesto causado queda como dato de trabajo para evitar forzar una tabla tributaria dentro del formulario.',
    ],
    summary: (values) => {
      const ingresos =
        toNumber(values.ingresosActividad) +
        toNumber(values.ingresosServicios) +
        toNumber(values.ingresosArriendos) +
        toNumber(values.otrosIngresos);
      const base = Math.max(
        ingresos - toNumber(values.costosGastos) - toNumber(values.gastosPersonales),
        0
      );
      const saldo =
        toNumber(values.impuestoCausado) -
        toNumber(values.anticipoPagado) -
        toNumber(values.retencionesRecibidas);
      return [
        { label: 'Ingresos gravados', value: formatMoney(ingresos) },
        { label: 'Base imponible', value: formatMoney(base) },
        {
          label: saldo >= 0 ? 'Saldo a pagar' : 'Crédito tributario',
          value: formatMoney(Math.abs(saldo)),
          tone: saldo >= 0 ? 'danger' : 'success',
        },
      ];
    },
  },
  {
    key: 'f102a',
    code: '102A',
    title: 'IR Persona Natural No Obligada',
    subtitle: 'Persona natural no obligada a llevar contabilidad.',
    frequency: 'Anual',
    category: 'Impuesto a la Renta',
    fields: [
      { key: 'identificacion', label: 'Cédula o RUC', type: 'text', defaultValue: '' },
      { key: 'anio', label: 'Año fiscal', type: 'number', defaultValue: new Date().getFullYear() - 1 },
      { key: 'ingresosRelacionDep', label: 'Ingresos relación dependencia', type: 'number', defaultValue: 0 },
      { key: 'ingresosServicios', label: 'Ingresos por honorarios', type: 'number', defaultValue: 0 },
      { key: 'ingresosArriendos', label: 'Ingresos por arrendamientos', type: 'number', defaultValue: 0 },
      { key: 'ingresosComercio', label: 'Ingresos actividad comercial', type: 'number', defaultValue: 0 },
      { key: 'gastosPersonales', label: 'Gastos personales', type: 'number', defaultValue: 0 },
      { key: 'impuestoCausado', label: 'Impuesto causado', type: 'number', defaultValue: 0 },
      { key: 'retencionesRecibidas', label: 'Retenciones recibidas', type: 'number', defaultValue: 0 },
      { key: 'anticipoPagado', label: 'Anticipo pagado', type: 'number', defaultValue: 0 },
    ],
    guide: [
      'Úsalo como hoja de trabajo anual para ingresos y deducciones personales.',
      'El impuesto causado se carga cuando ya tienes tu cálculo definitivo.',
    ],
    summary: (values) => {
      const ingresos =
        toNumber(values.ingresosRelacionDep) +
        toNumber(values.ingresosServicios) +
        toNumber(values.ingresosArriendos) +
        toNumber(values.ingresosComercio);
      const base = Math.max(ingresos - toNumber(values.gastosPersonales), 0);
      const saldo =
        toNumber(values.impuestoCausado) -
        toNumber(values.retencionesRecibidas) -
        toNumber(values.anticipoPagado);
      return [
        { label: 'Ingresos totales', value: formatMoney(ingresos) },
        { label: 'Base imponible', value: formatMoney(base) },
        {
          label: saldo >= 0 ? 'Saldo a pagar' : 'Crédito tributario',
          value: formatMoney(Math.abs(saldo)),
          tone: saldo >= 0 ? 'danger' : 'success',
        },
      ];
    },
  },
  {
    key: 'f105',
    code: '105',
    title: 'ICE',
    subtitle: 'Control operativo de impuesto a los consumos especiales.',
    frequency: 'Mensual',
    category: 'Otros Impuestos',
    fields: [
      { key: 'concepto', label: 'Concepto gravado', type: 'text', defaultValue: '' },
      { key: 'baseIce', label: 'Base imponible ICE', type: 'number', defaultValue: 0 },
      { key: 'tarifaIce', label: 'Tarifa ICE %', type: 'number', defaultValue: 0 },
      { key: 'tarifaIva', label: 'Tarifa IVA %', type: 'number', defaultValue: 15 },
    ],
    guide: [
      'El ICE se calcula sobre la base gravada del bien o servicio.',
      'Luego el IVA se calcula sobre base + ICE cuando aplica.',
    ],
    summary: (values) => {
      const ice = toNumber(values.baseIce) * (toNumber(values.tarifaIce) / 100);
      const iva = (toNumber(values.baseIce) + ice) * (toNumber(values.tarifaIva) / 100);
      const total = toNumber(values.baseIce) + ice + iva;
      return [
        { label: 'ICE', value: formatMoney(ice), tone: 'danger' },
        { label: 'IVA sobre base+ICE', value: formatMoney(iva) },
        { label: 'Total factura', value: formatMoney(total), tone: 'success' },
      ];
    },
  },
  {
    key: 'f106',
    code: '106',
    title: 'ISD',
    subtitle: 'Impuesto a la salida de divisas.',
    frequency: 'Mensual',
    category: 'Otros Impuestos',
    fields: [
      { key: 'concepto', label: 'Concepto', type: 'text', defaultValue: '' },
      { key: 'pagosExterior', label: 'Pago al exterior', type: 'number', defaultValue: 0 },
      { key: 'montoExento', label: 'Monto exento', type: 'number', defaultValue: 0 },
      { key: 'tasaIsd', label: 'Tasa ISD %', type: 'number', defaultValue: 5 },
      { key: 'creditosAplicados', label: 'Créditos o compensaciones', type: 'number', defaultValue: 0 },
    ],
    guide: [
      'El ISD grava el pago al exterior sobre la porción no exenta.',
      'Los créditos o compensaciones reducen el saldo neto por enterar.',
    ],
    summary: (values) => {
      const base = Math.max(toNumber(values.pagosExterior) - toNumber(values.montoExento), 0);
      const isd = base * (toNumber(values.tasaIsd) / 100);
      const saldo = Math.max(isd - toNumber(values.creditosAplicados), 0);
      return [
        { label: 'Base gravada', value: formatMoney(base) },
        { label: 'ISD causado', value: formatMoney(isd), tone: 'danger' },
        { label: 'Saldo neto', value: formatMoney(saldo), tone: 'success' },
      ];
    },
  },
  {
    key: 'f108',
    code: '108',
    title: 'Patrimonio Persona Natural',
    subtitle: 'Control del patrimonio neto al cierre.',
    frequency: 'Anual',
    category: 'Otros Impuestos',
    fields: [
      { key: 'identificacion', label: 'Cédula o RUC', type: 'text', defaultValue: '' },
      { key: 'anio', label: 'Año fiscal', type: 'number', defaultValue: new Date().getFullYear() - 1 },
      { key: 'activosLocales', label: 'Activos locales', type: 'number', defaultValue: 0 },
      { key: 'activosExterior', label: 'Activos en el exterior', type: 'number', defaultValue: 0 },
      { key: 'pasivosLocales', label: 'Pasivos locales', type: 'number', defaultValue: 0 },
      { key: 'pasivosExterior', label: 'Pasivos en el exterior', type: 'number', defaultValue: 0 },
    ],
    guide: [
      'Consolida activos y pasivos personales para estimar el patrimonio neto.',
      'Te sirve como hoja de trabajo antes del cierre patrimonial.',
    ],
    summary: (values) => {
      const activos = toNumber(values.activosLocales) + toNumber(values.activosExterior);
      const pasivos = toNumber(values.pasivosLocales) + toNumber(values.pasivosExterior);
      const patrimonio = activos - pasivos;
      return [
        { label: 'Activos totales', value: formatMoney(activos) },
        { label: 'Pasivos totales', value: formatMoney(pasivos) },
        { label: 'Patrimonio neto', value: formatMoney(patrimonio), tone: positiveTone(patrimonio) },
      ];
    },
  },
  {
    key: 'rdep',
    code: 'RDEP',
    title: 'Relación de Dependencia',
    subtitle: 'Resumen anual para control previo al anexo RDEP.',
    frequency: 'Anual',
    category: 'Anexos',
    fields: [
      { key: 'anio', label: 'Año fiscal', type: 'number', defaultValue: new Date().getFullYear() - 1 },
      { key: 'numeroEmpleados', label: 'Número de empleados', type: 'number', defaultValue: 0 },
      { key: 'sueldos', label: 'Sueldos y salarios', type: 'number', defaultValue: 0 },
      { key: 'decimos', label: 'Décimos', type: 'number', defaultValue: 0 },
      { key: 'fondosReserva', label: 'Fondos de reserva', type: 'number', defaultValue: 0 },
      { key: 'aportePersonal', label: 'Aporte personal IESS', type: 'number', defaultValue: 0 },
      { key: 'impuestoRetenido', label: 'Impuesto retenido total', type: 'number', defaultValue: 0 },
    ],
    guide: [
      'Usa este bloque como consolidado anual antes de preparar el anexo formal.',
      'Te ayuda a cuadrar remuneraciones, aportes e impuesto retenido.',
    ],
    summary: (values) => {
      const masa =
        toNumber(values.sueldos) +
        toNumber(values.decimos) +
        toNumber(values.fondosReserva);
      return [
        { label: 'Masa salarial', value: formatMoney(masa) },
        { label: 'Aporte personal', value: formatMoney(toNumber(values.aportePersonal)) },
        {
          label: 'Impuesto retenido',
          value: formatMoney(toNumber(values.impuestoRetenido)),
          tone: 'danger',
        },
      ];
    },
  },
];

const initialValuesFor = (definition: SriFormDefinition) =>
  Object.fromEntries(definition.fields.map((field) => [field.key, field.defaultValue]));

export function SriFormCenter({
  companyId,
  operationalForms = [],
}: {
  companyId: string | null | undefined;
  operationalForms?: OperationalFormDefinition[];
}) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [selectedFormKey, setSelectedFormKey] = useState<string>(
    operationalForms[0]?.key ?? 'f104a'
  );
  const [formValues, setFormValues] = useState<Record<string, number | string>>(
    initialValuesFor(formDefinitions[0])
  );
  const [saving, setSaving] = useState(false);
  const [loadingStoredForm, setLoadingStoredForm] = useState(false);
  const [workbenchStatus, setWorkbenchStatus] = useState<WorkbenchStatus | null>(null);

  const officialDefinitions = useMemo(() => {
    const operationalCodes = new Set(operationalForms.flatMap((form) => [form.code, ...(form.replaces ?? [])]));
    return formDefinitions.filter((definition) => !operationalCodes.has(definition.code));
  }, [operationalForms]);

  const groupedForms = useMemo(() => {
    const groups = new Map<string, Array<SriFormDefinition | OperationalFormDefinition>>();

    if (operationalForms.length > 0) {
      groups.set('Módulos operativos', operationalForms);
    }

    for (const definition of officialDefinitions) {
      const current = groups.get(definition.category) ?? [];
      current.push(definition);
      groups.set(definition.category, current);
    }

    return Array.from(groups.entries());
  }, [officialDefinitions, operationalForms]);

  const selectedOfficialForm = useMemo(
    () => officialDefinitions.find((form) => form.key === selectedFormKey) ?? null,
    [officialDefinitions, selectedFormKey]
  );

  const selectedOperationalForm = useMemo(
    () => operationalForms.find((form) => form.key === selectedFormKey) ?? null,
    [operationalForms, selectedFormKey]
  );

  useEffect(() => {
    if (!selectedOfficialForm) return;
    setFormValues(initialValuesFor(selectedOfficialForm));
    setWorkbenchStatus(null);
  }, [selectedOfficialForm]);

  const loadStoredForm = useCallback(async () => {
    if (!selectedOfficialForm || !companyId || !user) return;

    setLoadingStoredForm(true);
    setWorkbenchStatus({ tone: 'neutral', message: 'Consultando hoja de trabajo guardada desde API segura.' });
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/tributos-sri/forms/workbench?companyId=${encodeURIComponent(companyId)}&formKey=${encodeURIComponent(selectedOfficialForm.key)}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
      const payload = (await response.json()) as SriWorkbenchResponse & { error?: string };
      if (!response.ok) {
        throw new Error(payload.error || 'No se pudo cargar el formulario guardado.');
      }
      if (!payload.exists || !payload.form?.values) {
        setWorkbenchStatus({
          tone: 'warning',
          message: 'No hay una hoja de trabajo guardada para este formulario.',
        });
        return;
      }

      setFormValues((current) => ({
        ...current,
        ...payload.form?.values,
      }));
      setWorkbenchStatus({
        tone: 'success',
        message: 'Hoja de trabajo cargada desde API segura.',
      });
    } catch (error: any) {
      setWorkbenchStatus({
        tone: 'danger',
        message: error.message || 'No se pudo cargar la hoja de trabajo guardada.',
      });
      toast({
        variant: 'destructive',
        title: 'No se pudo cargar el formulario',
        description: error.message || 'Revisa tus permisos y vuelve a intentar.',
      });
    } finally {
      setLoadingStoredForm(false);
    }
  }, [companyId, selectedOfficialForm, toast, user]);

  useEffect(() => {
    void loadStoredForm();
  }, [loadStoredForm]);

  const metrics = useMemo(
    () => (selectedOfficialForm ? selectedOfficialForm.summary(formValues) : []),
    [selectedOfficialForm, formValues]
  );

  const handleValueChange = (key: string, value: number | string) => {
    setFormValues((current) => ({
      ...current,
      [key]: value,
    }));
  };

  const handleSave = async () => {
    if (!selectedOfficialForm) {
      return;
    }

    if (!companyId || !user) {
      toast({
        variant: 'destructive',
        title: 'Empresa no disponible',
        description: 'Necesitas una empresa activa para guardar el formulario.',
      });
      return;
    }

    setSaving(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/tributos-sri/forms/workbench?companyId=${encodeURIComponent(companyId)}&formKey=${encodeURIComponent(selectedOfficialForm.key)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ values: formValues }),
        },
      );
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'No se pudo guardar el formulario.');
      }

      setWorkbenchStatus({
        tone: 'success',
        message: 'Formulario guardado por API segura.',
      });
      toast({
        title: 'Formulario guardado',
        description: `${selectedOfficialForm.code} quedó guardado para la empresa activa.`,
      });
    } catch (error: any) {
      setWorkbenchStatus({
        tone: 'danger',
        message: error.message || 'No se pudo guardar el formulario.',
      });
      toast({
        variant: 'destructive',
        title: 'No se pudo guardar el formulario',
        description: error.message || 'Revisa tus permisos y vuelve a intentar.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Centro de formularios SRI</CardTitle>
        <CardDescription>
          Aquí conviven los módulos operativos tributarios y los formularios oficiales, ordenados por categoría y con
          persistencia por empresa donde aplica.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-5 px-3 pb-5 pt-3 sm:px-5 xl:grid-cols-[240px_minmax(0,1fr)] 2xl:grid-cols-[260px_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3 xl:sticky xl:top-5 xl:self-start">
          {groupedForms.map(([category, definitions]) => (
            <div key={category} className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                {category}
              </p>
              <div className="space-y-1">
                {definitions.map((definition) => (
                  <button
                    key={definition.key}
                    type="button"
                    onClick={() => setSelectedFormKey(definition.key)}
                    className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-2 rounded-md border px-3 py-2 text-left text-[13px] transition ${
                      selectedFormKey === definition.key
                        ? 'border-[#1e61f0] bg-[#1e61f0]/8 text-foreground shadow-sm'
                        : 'border-border bg-background text-muted-foreground hover:bg-muted/40 hover:text-foreground'
                    }`}
                  >
                    <span className="min-w-0 leading-5">
                      <span className="mr-2 font-semibold text-foreground">{definition.code}</span>
                      <span className="whitespace-normal break-words text-sm">{definition.title}</span>
                    </span>
                    <Badge variant="outline" className="mt-0.5 shrink-0 self-start text-[11px]">
                      {definition.frequency}
                    </Badge>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* min-w-0: las tablas anchas de un módulo no deben estirar la columna (ni la lista) en el celular;
            si no caben, se desplazan dentro de esta columna. */}
        <div className="min-w-0 space-y-4 overflow-x-auto">
          <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border bg-muted/20 px-4 py-4 sm:px-5">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline">
                  {selectedOperationalForm?.code ?? selectedOfficialForm?.code}
                </Badge>
                <Badge variant="secondary">
                  {selectedOperationalForm?.frequency ?? selectedOfficialForm?.frequency}
                </Badge>
                <Badge variant={selectedOperationalForm ? 'default' : 'outline'}>
                  {selectedOperationalForm ? 'Integrado con ContabFlow' : 'Hoja de trabajo SRI'}
                </Badge>
              </div>
              <h3 className="break-words text-xl font-semibold text-foreground">
                {selectedOperationalForm?.title ?? selectedOfficialForm?.title}
              </h3>
              <p className="text-sm text-muted-foreground">
                {selectedOperationalForm?.subtitle ?? selectedOfficialForm?.subtitle}
              </p>
              <p className="text-xs text-muted-foreground">
                {selectedOperationalForm
                  ? 'Este módulo calcula y además interactúa con procesos contables o exportaciones del sistema.'
                  : 'Este formulario oficial guarda datos por empresa y sirve como hoja de trabajo fiscal dentro del sistema.'}
              </p>
            </div>
            {selectedOfficialForm ? (
              <Button onClick={handleSave} disabled={saving || loadingStoredForm} className="shrink-0">
                {saving ? 'Guardando...' : loadingStoredForm ? 'Cargando...' : 'Guardar formulario'}
              </Button>
            ) : null}
          </div>

          {selectedOfficialForm && workbenchStatus ? (
            <div
              className={`rounded-md border px-4 py-3 text-sm ${
                workbenchStatus.tone === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : workbenchStatus.tone === 'danger'
                    ? 'border-red-200 bg-red-50 text-red-800'
                    : workbenchStatus.tone === 'warning'
                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                      : 'border-blue-200 bg-blue-50 text-blue-800'
              }`}
            >
              {workbenchStatus.message}
            </div>
          ) : null}

          {selectedOperationalForm ? (
            <div className="space-y-4">{selectedOperationalForm.content}</div>
          ) : selectedOfficialForm ? (
            <>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {metrics.map((metric) => (
                  <Card key={metric.label}>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-medium">{metric.label}</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <span
                        className={`text-2xl font-bold ${
                          metric.tone === 'danger'
                            ? 'text-red-600'
                            : metric.tone === 'success'
                              ? 'text-green-600'
                              : 'text-foreground'
                        }`}
                      >
                        {metric.value}
                      </span>
                    </CardContent>
                  </Card>
                ))}
              </div>

              <Card className="border-dashed">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Guía de llenado</CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-2 text-sm text-muted-foreground">
                    {selectedOfficialForm.guide.map((item) => (
                      <li key={item} className="flex gap-2">
                        <span className="mt-1 h-1.5 w-1.5 rounded-full bg-[#1e61f0]" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>

              <div className="grid gap-4 xl:grid-cols-2 2xl:grid-cols-3">
                {selectedOfficialForm.fields.map((field) => (
                  <div key={field.key} className="space-y-2">
                    <Label>{field.label}</Label>
                    {field.type === 'select' ? (
                      <Select
                        value={String(formValues[field.key] ?? field.defaultValue)}
                        onValueChange={(value) => handleValueChange(field.key, value)}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(field.options ?? []).map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <Input
                        type={field.type === 'number' ? 'number' : 'text'}
                        step={field.type === 'number' ? '0.01' : undefined}
                        value={String(formValues[field.key] ?? field.defaultValue)}
                        onChange={(event) =>
                          handleValueChange(
                            field.key,
                            field.type === 'number'
                              ? Number.isFinite(Number(event.target.value))
                                ? Number(event.target.value)
                                : 0
                              : event.target.value
                          )
                        }
                      />
                    )}
                    {field.description ? (
                      <p className="text-xs text-muted-foreground">{field.description}</p>
                    ) : null}
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}



