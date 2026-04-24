'use client';

import Link from 'next/link';
import { MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { getEffectiveAccountNature, getEffectiveFinancialGroup } from '@/lib/chart-of-accounts-import';

export type FirestoreAccount = {
  id: string;
  code: string;
  name: string;
  type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  nature?: 'DEBIT' | 'CREDIT' | null;
  financialGroup?:
    | 'CURRENT_ASSET'
    | 'NON_CURRENT_ASSET'
    | 'CURRENT_LIABILITY'
    | 'NON_CURRENT_LIABILITY'
    | 'EQUITY'
    | 'INCOME'
    | 'EXPENSE'
    | null;
  parentId: string | null;
  isActive: boolean;
};

interface AccountListProps {
  accounts: FirestoreAccount[];
  onDelete?: (account: FirestoreAccount) => void;
}

type FlatAccount = FirestoreAccount & {
  level: string;
  status: string;
  natureLabel: string;
  financialGroupLabel: string;
};

const accountTypeToSpanish = {
  ASSET: 'Activo',
  LIABILITY: 'Pasivo',
  EQUITY: 'Patrimonio',
  INCOME: 'Ingreso',
  EXPENSE: 'Gasto',
};

const financialGroupToSpanish = {
  CURRENT_ASSET: 'Activo corriente',
  NON_CURRENT_ASSET: 'Activo no corriente',
  CURRENT_LIABILITY: 'Pasivo corriente',
  NON_CURRENT_LIABILITY: 'Pasivo no corriente',
  EQUITY: 'Patrimonio',
  INCOME: 'Ingreso',
  EXPENSE: 'Gasto',
} as const;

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
};

export function AccountList({ accounts, onDelete }: AccountListProps) {
  const parentIds = new Set(accounts.map((account) => account.parentId).filter(Boolean));

  const flatAccounts: FlatAccount[] = accounts.map((account) => ({
    ...account,
    level: parentIds.has(account.code) ? 'Grupo' : 'Detalle',
    status: account.isActive ? 'Activa' : 'Inactiva',
    natureLabel:
      getEffectiveAccountNature(account) === 'CREDIT' ? 'Acreedora' : 'Deudora',
    financialGroupLabel: financialGroupToSpanish[getEffectiveFinancialGroup(account)],
  }));

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Código</TableHead>
          <TableHead>Nombre</TableHead>
          <TableHead>Tipo</TableHead>
          <TableHead>Naturaleza</TableHead>
          <TableHead>Clasificación</TableHead>
          <TableHead>Nivel</TableHead>
          <TableHead>Estado</TableHead>
          <TableHead className="text-right">Acciones</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {flatAccounts.map((account) => (
          <TableRow key={account.id}>
            <TableCell className="font-mono">{account.code}</TableCell>
            <TableCell className="font-medium">{account.name}</TableCell>
            <TableCell>
              <Badge
                variant="outline"
                className={cn(
                  'rounded-[5px] border-transparent font-normal',
                  tipoCuentaBadgeColor(account.type)
                )}
              >
                {accountTypeToSpanish[account.type]}
              </Badge>
            </TableCell>
            <TableCell>
              <Badge variant="secondary" className="rounded-[5px]">
                {account.natureLabel}
              </Badge>
            </TableCell>
            <TableCell>
              <Badge variant="outline" className="rounded-[5px]">
                {account.financialGroupLabel}
              </Badge>
            </TableCell>
            <TableCell>
              <Badge variant="secondary" className="rounded-[5px]">
                {account.level}
              </Badge>
            </TableCell>
            <TableCell>
              <Badge
                className={cn(
                  'rounded-[5px]',
                  account.isActive ? 'bg-primary' : 'bg-destructive'
                )}
              >
                {account.status}
              </Badge>
            </TableCell>
            <TableCell className="text-right">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem asChild>
                    <Link href={`/plan-de-cuentas/${account.code}/editar`}>
                      <Pencil className="mr-2 h-4 w-4" />
                      Editar
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="text-red-500"
                    onClick={() => onDelete?.(account)}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Eliminar
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
