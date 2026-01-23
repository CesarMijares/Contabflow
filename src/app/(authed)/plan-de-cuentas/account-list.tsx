'use client';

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

export type FirestoreAccount = {
  id: string;
  code: string;
  name: string;
  type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  parentId: string | null;
  isActive: boolean;
};

interface AccountListProps {
  accounts: FirestoreAccount[];
}

type FlatAccount = FirestoreAccount & {
    level: string;
    status: string;
};

const accountTypeToSpanish = {
  ASSET: 'Activo',
  LIABILITY: 'Pasivo',
  EQUITY: 'Patrimonio',
  INCOME: 'Ingreso',
  EXPENSE: 'Gasto',
};

const tipoCuentaBadgeColor = (tipo: FirestoreAccount['type']) => {
    switch (tipo) {
      case 'ASSET':
        return 'bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-300';
      case 'LIABILITY':
        return 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300';
      case 'EQUITY':
        return 'bg-purple-100 text-purple-800 dark:bg-purple-900/50 dark:text-purple-300';
      case 'INCOME':
        return 'bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-300';
      case 'EXPENSE':
        return 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-300';
      default:
        return 'bg-gray-100 text-gray-800 dark:bg-gray-900/50 dark:text-gray-300';
    }
  }

export function AccountList({ accounts }: AccountListProps) {
  const parentIds = new Set(accounts.map(a => a.parentId).filter(Boolean));

  const flatAccounts: FlatAccount[] = accounts.map(account => ({
      ...account,
      level: parentIds.has(account.code) ? 'Grupo' : 'Detalle',
      status: account.isActive ? 'Activa' : 'Inactiva'
  }));


  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Código</TableHead>
          <TableHead>Nombre</TableHead>
          <TableHead>Tipo</TableHead>
          <TableHead>Nivel</TableHead>
          <TableHead>Estado</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {flatAccounts.map(account => (
          <TableRow key={account.id}>
            <TableCell className="font-mono">{account.code}</TableCell>
            <TableCell className="font-medium">{account.name}</TableCell>
            <TableCell>
              <Badge variant="outline" className={cn('rounded-[5px] border-transparent font-normal', tipoCuentaBadgeColor(account.type))}>
                {accountTypeToSpanish[account.type]}
              </Badge>
            </TableCell>
            <TableCell>
                <Badge variant="secondary" className='rounded-[5px]'>
                    {account.level}
                </Badge>
            </TableCell>
            <TableCell>
              <Badge className={cn('rounded-[5px]', account.isActive ? 'bg-primary' : 'bg-destructive')}>
                {account.status}
              </Badge>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
