'use client';

import Link from 'next/link';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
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
import { Plus } from 'lucide-react';

type Transaction = {
  type: 'Ingreso' | 'Egreso';
  concept: string;
  date: string;
  amount: number;
  status: 'Pagado' | 'Procesado' | 'Pendiente';
};

const transactions: Transaction[] = [];

const formatCurrency = (value: number) => {
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

export function RecentTransactions() {
  return (
    <Card className="rounded-[5px]">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="font-headline text-lg">
          Transacciones Recientes
        </CardTitle>
        {transactions.length > 0 && (
            <Link
            href="/transactions"
            className="text-sm font-medium text-primary hover:underline"
            >
            Ver todas
            </Link>
        )}
      </CardHeader>
      <CardContent className="p-0">
        {transactions.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-4 p-8 text-center">
            <h3 className="text-lg font-semibold text-foreground">Aún no tienes transacciones</h3>
            <p className="text-sm text-muted-foreground">Crea tu primer asiento contable para ver tus movimientos aquí.</p>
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
                    <TableHead>Tipo</TableHead>
                    <TableHead>Concepto</TableHead>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Monto</TableHead>
                    <TableHead>Estado</TableHead>
                </TableRow>
                </TableHeader>
                <TableBody>
                {transactions.map((transaction, index) => (
                    <TableRow key={index} className="hover:bg-muted/50">
                    <TableCell>
                        <Badge
                        variant="outline"
                        className={cn(
                            'font-medium',
                            transaction.type === 'Ingreso'
                            ? 'border-green-200 bg-green-50 text-green-700 dark:border-green-800 dark:bg-green-950/50 dark:text-green-400'
                            : 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/50 dark:text-red-400'
                        )}
                        >
                        {transaction.type}
                        </Badge>
                    </TableCell>
                    <TableCell className="font-medium text-foreground">
                        {transaction.concept}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                        {transaction.date}
                    </TableCell>
                    <TableCell
                        className={cn(
                        'font-semibold',
                        transaction.type === 'Ingreso'
                            ? 'text-green-600 dark:text-green-500'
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
                            transaction.status === 'Pagado' &&
                            'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-400',
                            transaction.status === 'Procesado' &&
                            'border-gray-300 bg-gray-100 text-gray-600 dark:border-gray-700 dark:bg-gray-800/80 dark:text-gray-400',
                            transaction.status === 'Pendiente' &&
                            'border-yellow-200 bg-yellow-50 text-yellow-700 dark:border-yellow-800 dark:bg-yellow-950/50 dark:text-yellow-400'
                        )}
                        >
                        {transaction.status}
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
