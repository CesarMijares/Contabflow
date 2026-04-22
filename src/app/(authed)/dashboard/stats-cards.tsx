'use client';

import { useMemo } from 'react';
import { collection, query } from 'firebase/firestore';
import { DollarSign, TrendingDown, TrendingUp } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { useCollection, useFirebase, useMemoFirebase } from '@/firebase';

type JournalEntry = {
  id: string;
  date: string;
  status: string;
  totals?: {
    debe?: number;
    haber?: number;
  };
};

const formatCurrency = (value: number) =>
  `$${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export function StatsCards() {
  const { userProfile } = useAuth();
  const { firestore } = useFirebase();

  const entriesQuery = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return query(
      collection(
        firestore,
        'companies',
        userProfile.activeCompanyId,
        'journal_entries'
      )
    );
  }, [firestore, userProfile?.activeCompanyId]);

  const { data: entries, isLoading } = useCollection<JournalEntry>(entriesQuery);

  const stats = useMemo(() => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();

    const currentMonthEntries = (entries ?? []).filter((entry) => {
      if (!entry.date) return false;
      const entryDate = new Date(`${entry.date}T00:00:00`);
      return (
        !Number.isNaN(entryDate.getTime()) &&
        entryDate.getFullYear() === currentYear &&
        entryDate.getMonth() === currentMonth
      );
    });

    const ingresos = currentMonthEntries.reduce(
      (sum, entry) => sum + Number(entry.totals?.haber ?? 0),
      0
    );
    const egresos = currentMonthEntries.reduce(
      (sum, entry) => sum + Number(entry.totals?.debe ?? 0),
      0
    );

    return [
      {
        title: 'INGRESOS DEL MES',
        value: ingresos,
        icon: TrendingUp,
        color: 'text-green-500',
        borderColor: 'border-l-green-500',
      },
      {
        title: 'EGRESOS DEL MES',
        value: egresos,
        icon: TrendingDown,
        color: 'text-red-500',
        borderColor: 'border-l-red-500',
      },
      {
        title: 'SALDO DEL MES',
        value: ingresos - egresos,
        icon: DollarSign,
        color: 'text-blue-500',
        borderColor: 'border-l-blue-500',
      },
    ];
  }, [entries]);

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
      {stats.map((stat) => (
        <Card key={stat.title} className={`rounded-[5px] border-l-4 ${stat.borderColor}`}>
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
