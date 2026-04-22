'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { collection, limit, orderBy, query } from 'firebase/firestore';
import { Plus } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { useCollection, useFirebase, useMemoFirebase } from '@/firebase';

type Transaction = {
  id: string;
  description: string;
  date: string;
  status: 'POSTED' | 'DRAFT' | 'REVERSED' | string;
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

const formatStatus = (status: string) => {
  switch (status) {
    case 'POSTED':
      return 'Publicado';
    case 'DRAFT':
      return 'Borrador';
    case 'REVERSED':
      return 'Revertido';
    default:
      return status;
  }
};

export function RecentTransactions() {
  const { userProfile } = useAuth();
  const { firestore } = useFirebase();

  const transactionsQuery = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return query(
      collection(
        firestore,
        'companies',
        userProfile.activeCompanyId,
        'journal_entries'
      ),
      orderBy('date', 'desc'),
      limit(5)
    );
  }, [firestore, userProfile?.activeCompanyId]);

  const { data: transactions, isLoading } = useCollection<Transaction>(transactionsQuery);

  const normalizedTransactions = useMemo(
    () =>
      (transactions ?? []).map((transaction) => ({
        ...transaction,
        amount: Number(transaction.totals?.debe ?? 0),
      })),
    [transactions]
  );

  return (
    <Card className="rounded-[5px]">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="font-headline text-lg">Transacciones Recientes</CardTitle>
        {!isLoading && normalizedTransactions.length > 0 && (
          <Link href="/transactions" className="text-sm font-medium text-primary hover:underline">
            Ver todas
          </Link>
        )}
      </CardHeader>
      <CardContent className="p-0">
        {isLoading ? (
          <div className="space-y-3 p-6">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : normalizedTransactions.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-4 p-8 text-center">
            <h3 className="text-lg font-semibold text-foreground">Aún no tienes transacciones</h3>
            <p className="text-sm text-muted-foreground">
              Crea tu primer asiento contable para ver tus movimientos aquí.
            </p>
            <Button asChild className="rounded-[3px]">
              <Link href="/libro-diario/nuevo">
                <Plus className="mr-2 h-4 w-4" />
                Crear Asiento
              </Link>
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Concepto</TableHead>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Monto</TableHead>
                  <TableHead>Estado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {normalizedTransactions.map((transaction) => (
                  <TableRow key={transaction.id} className="hover:bg-muted/50">
                    <TableCell className="font-medium text-foreground">
                      {transaction.description}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {transaction.date}
                    </TableCell>
                    <TableCell
                      className={cn(
                        'font-semibold',
                        transaction.amount >= 0
                          ? 'text-blue-600 dark:text-blue-500'
                          : 'text-red-600 dark:text-red-500'
                      )}
                    >
                      {formatCurrency(transaction.amount)}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={cn(
                          'font-normal capitalize',
                          transaction.status === 'POSTED' &&
                            'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-400',
                          transaction.status === 'DRAFT' &&
                            'border-gray-300 bg-gray-100 text-gray-600 dark:border-gray-700 dark:bg-gray-800/80 dark:text-gray-400',
                          transaction.status === 'REVERSED' &&
                            'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-400'
                        )}
                      >
                        {formatStatus(transaction.status)}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
