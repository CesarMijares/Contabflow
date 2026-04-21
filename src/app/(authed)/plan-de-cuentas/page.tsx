'use client';

import {
  Search,
  ChevronDown,
  Plus,
  Filter,
  ListTree,
  List,
  BookCopy,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { AccountTree } from './account-tree';
import { useState, useMemo } from 'react';
import { AccountList, type FirestoreAccount } from './account-list';
import Link from 'next/link';
import { useAuth } from '@/contexts/auth-context';
import { useCollection, useFirebase, useMemoFirebase } from '@/firebase';
import { collection, orderBy, query } from 'firebase/firestore';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';

const initialStats = [
  { title: 'Total Cuentas', value: 0, color: 'text-foreground' },
  { title: 'Activos', value: 0, color: 'text-blue-500' },
  { title: 'Pasivos', value: 0, color: 'text-red-500' },
  { title: 'Patrimonio', value: 0, color: 'text-purple-500' },
  { title: 'Ingresos', value: 0, color: 'text-green-500' },
  { title: 'Gastos', value: 0, color: 'text-orange-500' },
];

type AccountTreeNode = FirestoreAccount & {
  children: AccountTreeNode[];
};

export default function PlanDeCuentasPage() {
  const [viewMode, setViewMode] = useState<'tree' | 'list'>('tree');
  const { userProfile } = useAuth();
  const { firestore } = useFirebase();

  const accountsQuery = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return query(
      collection(
        firestore,
        'companies',
        userProfile.activeCompanyId,
        'chart_of_accounts'
      ),
      orderBy('code')
    );
  }, [firestore, userProfile?.activeCompanyId]);

  const { data: accounts, isLoading } =
    useCollection<FirestoreAccount>(accountsQuery);

  const accountTree = useMemo(() => {
    if (!accounts) return [];

    const accountsMap = new Map<string, AccountTreeNode>(
      accounts.map((acc) => [acc.code, { ...acc, children: [] }])
    );
    const tree: AccountTreeNode[] = [];

    accounts.forEach((acc) => {
      if (acc.parentId && accountsMap.has(acc.parentId)) {
        accountsMap.get(acc.parentId)?.children.push(accountsMap.get(acc.code)!);
      } else {
        tree.push(accountsMap.get(acc.code)!);
      }
    });

    return tree;
  }, [accounts]);

  const statsCalculated = useMemo(() => {
    if (isLoading || !accounts || !accountTree) return initialStats;
    return [
      {
        title: 'Total Cuentas',
        value: accounts.length,
        color: 'text-foreground',
      },
      {
        title: 'Activos',
        value: accountTree.filter((a) => a.type === 'ASSET').length,
        color: 'text-blue-500',
      },
      {
        title: 'Pasivos',
        value: accountTree.filter((a) => a.type === 'LIABILITY').length,
        color: 'text-red-500',
      },
      {
        title: 'Patrimonio',
        value: accountTree.filter((a) => a.type === 'EQUITY').length,
        color: 'text-purple-500',
      },
      {
        title: 'Ingresos',
        value: accountTree.filter((a) => a.type === 'INCOME').length,
        color: 'text-green-500',
      },
      {
        title: 'Gastos',
        value: accountTree.filter((a) => a.type === 'EXPENSE').length,
        color: 'text-orange-500',
      },
    ];
  }, [accounts, accountTree, isLoading]);

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Plan de Cuentas
            </h1>
            <p className="text-sm text-muted-foreground">
              Gestiona la estructura jerárquica de cuentas contables de tu
              empresa.
            </p>
          </div>
        </div>
        <Button
          asChild
          className="bg-[#1e61f0] hover:bg-[#1e61f0]/90 rounded-[3px]"
        >
          <Link href="/plan-de-cuentas/nuevo">
            <Plus className="mr-2 h-4 w-4" />
            Nueva Cuenta
          </Link>
        </Button>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-7xl space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
            {statsCalculated.map((stat) => (
              <Card key={stat.title} className="rounded-[5px]">
                <CardHeader className="flex flex-row items-center justify-between space-y-0 p-4 pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">
                    {stat.title}
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                  <div className={`text-2xl font-bold ${stat.color}`}>
                    {isLoading ? <Skeleton className="h-7 w-12" /> : stat.value}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="flex flex-col items-center gap-4 md:flex-row">
            <div className="relative w-full flex-grow">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
              <Input
                placeholder="Buscar por código o nombre..."
                className="w-full rounded-[5px] pl-10"
              />
            </div>
            <div className="flex w-full flex-shrink-0 gap-4 md:w-auto">
              <Button
                variant="outline"
                className="w-full justify-center gap-2 rounded-[5px] text-muted-foreground md:w-auto"
              >
                <Filter className="h-4 w-4" />
                Todos los tipos
                <ChevronDown className="h-4 w-4" />
              </Button>
              <div className="flex">
                <Button
                  variant="outline"
                  className="rounded-r-none rounded-l-[3px]"
                  onClick={() => setViewMode('tree')}
                  data-active={viewMode === 'tree'}
                >
                  <ListTree className="h-4 w-4 mr-2" />
                  Árbol
                </Button>
                <Button
                  variant="outline"
                  className="rounded-l-none rounded-r-[3px]"
                  onClick={() => setViewMode('list')}
                  data-active={viewMode === 'list'}
                >
                  <List className="h-4 w-4 mr-2" />
                  Lista
                </Button>
              </div>
            </div>
          </div>
          {isLoading ? (
            <Card className="rounded-[5px]">
              <CardContent className="p-8">
                <Skeleton className="h-48 w-full" />
              </CardContent>
            </Card>
          ) : accounts && accounts.length > 0 ? (
            <div className="rounded-[5px] border">
              {viewMode === 'tree' ? (
                <AccountTree accounts={accountTree} />
              ) : (
                <AccountList accounts={accounts} />
              )}
            </div>
          ) : (
            <Card className="rounded-[5px]">
              <CardContent className="flex flex-col items-center justify-center gap-4 p-8 text-center">
                <BookCopy className="h-12 w-12 text-muted-foreground" />
                <h3 className="text-xl font-semibold text-foreground">
                  Tu plan de cuentas está vacío
                </h3>
                <p className="text-sm text-muted-foreground">
                  Al parecer hubo un problema al crear tu empresa. Por favor, intenta crear una nueva empresa.
                </p>
                <Button asChild className="rounded-[3px]">
                    <Link href="/empresas">
                        <Plus className="mr-2 h-4 w-4" />
                        Ir a Mis Empresas
                    </Link>
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      </main>
    </div>
  );
}
