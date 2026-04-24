'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { ChevronRight, Folder, File, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { getEffectiveAccountNature, getEffectiveFinancialGroup } from '@/lib/chart-of-accounts-import';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export type Account = {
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
  children?: Account[];
};

interface AccountTreeProps {
  accounts: Account[];
  onDelete?: (account: Account) => void;
}

interface AccountRowProps {
  account: Account;
  level: number;
  onDelete?: (account: Account) => void;
}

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

const AccountRow: React.FC<AccountRowProps> = ({ account, level, onDelete }) => {
  const [isOpen, setIsOpen] = React.useState(level < 2);

  const children = account.children ?? [];
  const hasChildren = children.length > 0;
  const Icon = hasChildren ? Folder : File;
  
  const getAccountColorClass = (tipo: Account['type']) => {
    switch (tipo) {
      case 'ASSET':
        return 'text-blue-500';
      case 'LIABILITY':
        return 'text-red-500';
      case 'EQUITY':
        return 'text-purple-500';
      case 'INCOME':
        return 'text-green-500';
      case 'EXPENSE':
        return 'text-orange-500';
      default:
        return 'text-muted-foreground';
    }
  };

  const tipoCuentaBadgeColor = (tipo: Account['type']) => {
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

  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen} asChild>
      <div className='group'>
        <div
          className={cn(
            'flex items-center justify-between rounded-md p-2 group-hover:bg-muted/50'
          )}
          style={{ paddingLeft: `${level * 24 + 8}px` }}
        >
          <CollapsibleTrigger asChild>
            <div className="flex flex-1 items-center gap-2 cursor-pointer">
              {hasChildren ? (
                <ChevronRight
                  className={cn(
                    'h-4 w-4 transition-transform',
                    isOpen && 'rotate-90'
                  )}
                />
              ) : (
                <span className="w-4" />
              )}
              <Icon className={cn('h-4 w-4', getAccountColorClass(account.type))} />
              <span className="font-mono text-sm">{account.code}</span>
              <span className="font-semibold">{account.name}</span>
            </div>
          </CollapsibleTrigger>
          <div className="flex items-center gap-2">
            <Badge
              className={cn(
                'rounded-[5px] border-transparent px-3 py-1 text-xs font-normal',
                tipoCuentaBadgeColor(account.type)
              )}
            >
              {accountTypeToSpanish[account.type]}
            </Badge>
            <Badge variant="secondary" className="rounded-[5px]">
              {getEffectiveAccountNature(account) === 'CREDIT' ? 'Acreedora' : 'Deudora'}
            </Badge>
            <Badge variant="outline" className="rounded-[5px]">
              {financialGroupToSpanish[getEffectiveFinancialGroup(account)]}
            </Badge>
            {!hasChildren && (
              <Button variant="outline" size="sm" className="h-7 rounded-md">
                Detalle
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-7 w-7 opacity-0 group-hover:opacity-100 focus:opacity-100">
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
          </div>
        </div>
        <CollapsibleContent>
          {hasChildren &&
            children.map((child) => (
              <AccountRow
                key={child.code}
                account={child}
                level={level + 1}
                onDelete={onDelete}
              />
            ))}
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
};

export function AccountTree({ accounts, onDelete }: AccountTreeProps) {
  return (
    <div className="space-y-1 p-2">
      {accounts.map((account) => (
        <AccountRow key={account.code} account={account} level={0} onDelete={onDelete} />
      ))}
    </div>
  );
}
