'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DollarSign, TrendingDown, TrendingUp } from 'lucide-react';

const formatCurrency = (value: number) => {
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
};

const stats = [
  {
    title: 'INGRESOS DEL MES',
    value: 45320,
    icon: TrendingUp,
    color: 'text-green-500',
    borderColor: 'border-l-green-500',
  },
  {
    title: 'EGRESOS DEL MES',
    value: 28150,
    icon: TrendingDown,
    color: 'text-red-500',
    borderColor: 'border-l-red-500',
  },
  {
    title: 'SALDO',
    value: 17170,
    icon: DollarSign,
    color: 'text-blue-500',
    borderColor: 'border-l-blue-500',
  },
];

export function StatsCards() {
  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
      {stats.map((stat) => (
        <Card key={stat.title} className={`border-l-4 ${stat.borderColor} rounded-[5px]`}>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {stat.title}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className={`text-3xl font-bold ${stat.color}`}>
              {formatCurrency(stat.value)}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
