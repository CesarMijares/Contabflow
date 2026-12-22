'use client';

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export type DashboardMetricKey =
  | 'receivables'
  | 'payables'
  | 'netExpected'
  | 'monthCollections'
  | 'monthPayments'
  | 'income'
  | 'expenses'
  | 'balance';

export type DashboardChartPoint = {
  month: string;
  receivables: number;
  payables: number;
  netExpected: number;
  monthCollections: number;
  monthPayments: number;
  income: number;
  expenses: number;
  balance: number;
};

const metricLabels: Record<DashboardMetricKey, string> = {
  receivables: 'Cuentas por cobrar',
  payables: 'Cuentas por pagar',
  netExpected: 'Flujo neto esperado',
  monthCollections: 'Cobrado este mes',
  monthPayments: 'Pagado este mes',
  income: 'Ingresos del mes',
  expenses: 'Gastos del mes',
  balance: 'Resultado del mes',
};

const metricColors: Record<DashboardMetricKey, string> = {
  receivables: '#2563eb',
  payables: '#ef4444',
  netExpected: '#16a34a',
  monthCollections: '#22c55e',
  monthPayments: '#d97706',
  income: '#22c55e',
  expenses: '#ef4444',
  balance: '#3b82f6',
};

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);

const formatCompactCurrency = (value: number) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);

const calculateVariation = (current: number, previous: number) => {
  const difference = current - previous;
  if (previous === 0) {
    return {
      difference,
      percentage: current === 0 ? 0 : 100,
    };
  }

  return {
    difference,
    percentage: (difference / Math.abs(previous)) * 100,
  };
};

export function DashboardMetricChart({
  data,
  selectedMetric,
}: {
  data: DashboardChartPoint[];
  selectedMetric: DashboardMetricKey;
}) {
  const color = metricColors[selectedMetric];
  const label = metricLabels[selectedMetric];
  const current = data.at(-1)?.[selectedMetric] ?? 0;
  const previous = data.at(-2)?.[selectedMetric] ?? 0;
  const variation = calculateVariation(current, previous);
  const isPositive = variation.difference >= 0;

  return (
    <Card className="h-full border-blue-100 bg-white shadow-sm">
      <CardHeader className="flex flex-col gap-2 border-b border-blue-50 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-sm font-medium text-muted-foreground">Comparación mensual</p>
          <CardTitle className="mt-1 text-xl text-blue-950">{label}</CardTitle>
        </div>
        <div className="rounded-md bg-slate-50 px-3 py-2 text-right">
          <p className="text-sm text-muted-foreground">Mes actual</p>
          <p className="text-lg font-semibold text-slate-950">{formatCurrency(current)}</p>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span
            className={`rounded-md px-2.5 py-1 font-semibold ${
              isPositive ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'
            }`}
          >
            {isPositive ? 'Más que el mes anterior' : 'Menos que el mes anterior'}
          </span>
          <span className="text-muted-foreground">
            {formatCurrency(Math.abs(variation.difference))} · {Math.abs(variation.percentage).toFixed(1)}%
          </span>
        </div>

        <div className="h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ left: 4, right: 10, top: 12, bottom: 0 }}>
              <defs>
                <linearGradient id={`metric-${selectedMetric}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={color} stopOpacity={0.28} />
                  <stop offset="95%" stopColor={color} stopOpacity={0.03} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fontSize: 12 }} />
              <YAxis
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 12 }}
                tickFormatter={(value) => formatCompactCurrency(Number(value))}
              />
              <Tooltip
                formatter={(value) => [formatCurrency(Number(value)), label]}
                labelClassName="font-semibold text-slate-950"
                contentStyle={{
                  borderRadius: 8,
                  border: '1px solid #dbeafe',
                  boxShadow: '0 14px 34px rgba(15, 23, 42, 0.12)',
                }}
              />
              <Area
                type="monotone"
                dataKey={selectedMetric}
                stroke={color}
                strokeWidth={3}
                fill={`url(#metric-${selectedMetric})`}
                activeDot={{ r: 5 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}
