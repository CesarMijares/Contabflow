'use client';

import { useMemo } from 'react';
import { DollarSign, TrendingDown, TrendingUp } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import type { DashboardMetricKey } from './dashboard-metric-chart';

type MonthlyStats = {
  income: number;
  expenses: number;
  balance: number;
};

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);

export function StatsCards({
  stats,
  isLoading = false,
  selectedMetric,
  onSelectMetric,
}: {
  stats: MonthlyStats;
  isLoading?: boolean;
  selectedMetric?: DashboardMetricKey;
  onSelectMetric?: (metric: DashboardMetricKey) => void;
}) {
  const cards = useMemo(() => {
    return [
      {
        title: 'Ingresos del mes',
        value: stats.income,
        metric: 'income' as const,
        icon: TrendingUp,
        color: 'text-green-500',
        borderColor: 'border-l-green-500',
      },
      {
        title: 'Gastos del mes',
        value: stats.expenses,
        metric: 'expenses' as const,
        icon: TrendingDown,
        color: 'text-red-500',
        borderColor: 'border-l-red-500',
      },
      {
        title: 'Resultado del mes',
        value: stats.balance,
        metric: 'balance' as const,
        icon: DollarSign,
        color: 'text-blue-500',
        borderColor: 'border-l-blue-500',
      },
    ];
  }, [stats.balance, stats.expenses, stats.income]);

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
      {cards.map((stat) => (
        <Card
          key={stat.title}
          role="button"
          tabIndex={0}
          onClick={() => onSelectMetric?.(stat.metric)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onSelectMetric?.(stat.metric);
            }
          }}
          className={`rounded-[5px] border-l-4 transition ${
            selectedMetric === stat.metric ? 'ring-2 ring-blue-500 ring-offset-2' : 'hover:shadow-lg'
          } ${stat.borderColor}`}
        >
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {stat.title}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className={`text-3xl font-bold ${stat.color}`}>
              {isLoading ? <Skeleton className="h-9 w-28" /> : formatCurrency(stat.value)}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
