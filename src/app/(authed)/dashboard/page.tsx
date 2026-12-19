'use client';

import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { RecentTransactions } from './recent-transactions';
import { StatsCards } from './stats-cards';
import {
  DashboardMetricChart,
  type DashboardChartPoint,
  type DashboardMetricKey,
} from './dashboard-metric-chart';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Bell,
  Building,
  CreditCard,
  TrendingUp,
  User,
  Wallet,
} from 'lucide-react';
import { useCompanyAccess } from '@/hooks/use-company-access';
import { formatPlanDate, getRemainingPlanDays, isPlanExpired } from '@/lib/billing';
import { ProximoVencimientoHero } from '@/components/tributos-sri/calendario-tributario';
import { FirstSteps } from '@/components/onboarding/first-steps';

type DashboardMetric = {
  monthlyTransactions: number;
  growthPercentage: number | null;
};

type DashboardTransaction = {
  id: string;
  description: string;
  date: string;
  status: 'POSTED' | 'DRAFT' | 'REVERSED' | string;
  totals?: {
    debe?: number;
    haber?: number;
  };
};

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatCurrency = (value: unknown) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(numberValue(value));

export default function DashboardPage() {
  const { user, userProfile, isLoading } = useAuth();
  const router = useRouter();
  const { company } = useCompanyAccess();
  const [dashboardMetrics, setDashboardMetrics] = useState<DashboardMetric>({
    monthlyTransactions: 0,
    growthPercentage: null,
  });
  const [monthlyStats, setMonthlyStats] = useState({
    income: 0,
    expenses: 0,
    balance: 0,
  });
  const [recentTransactions, setRecentTransactions] = useState<DashboardTransaction[]>([]);
  const [isDashboardSummaryLoading, setIsDashboardSummaryLoading] = useState(true);
  const [financialSnapshot, setFinancialSnapshot] = useState({
    receivables: 0,
    payables: 0,
    netExpected: 0,
    monthCollections: 0,
    monthPayments: 0,
    pendingInvoices: 0,
    pendingPurchases: 0,
  });
  const [selectedMetric, setSelectedMetric] = useState<DashboardMetricKey>('receivables');
  const [monthlyChart, setMonthlyChart] = useState<DashboardChartPoint[]>([]);

  useEffect(() => {
    if (isLoading) return;

    if (!user) {
      router.push('/login');
      return;
    }

    if (!userProfile) {
      return;
    }
  }, [user, userProfile, isLoading, router]);

  const loadDashboardSummary = useCallback(async () => {
    if (!user || !userProfile?.activeCompanyId) return;

    try {
      setIsDashboardSummaryLoading(true);
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/dashboard/summary?companyId=${encodeURIComponent(userProfile.activeCompanyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo cargar el dashboard.');

      setDashboardMetrics({
        monthlyTransactions: result.monthlyTransactions ?? 0,
        growthPercentage: result.growthPercentage ?? null,
      });
      setMonthlyStats({
        income: result.currentMonthIncome ?? 0,
        expenses: result.currentMonthExpenses ?? 0,
        balance: result.currentMonthBalance ?? 0,
      });
      setRecentTransactions((result.recentTransactions ?? []) as DashboardTransaction[]);
      setFinancialSnapshot({
        receivables: result.receivables ?? 0,
        payables: result.payables ?? 0,
        netExpected: result.netExpected ?? 0,
        monthCollections: result.monthCollections ?? 0,
        monthPayments: result.monthPayments ?? 0,
        pendingInvoices: result.pendingInvoices ?? 0,
        pendingPurchases: result.pendingPurchases ?? 0,
      });
      setMonthlyChart((result.monthlyChart ?? []) as DashboardChartPoint[]);
    } finally {
      setIsDashboardSummaryLoading(false);
    }
  }, [user, userProfile?.activeCompanyId]);

  useEffect(() => {
    void loadDashboardSummary().catch(() => {
      setDashboardMetrics({ monthlyTransactions: 0, growthPercentage: null });
    });
  }, [loadDashboardSummary]);

  const notifications = useMemo(() => [], []);
  const remainingPlanDays = getRemainingPlanDays(company?.planExpiresAt);
  const planExpired = isPlanExpired(company?.planExpiresAt);
  const showPlanWarning =
    planExpired || (remainingPlanDays !== null && [7, 3, 1].includes(remainingPlanDays));


  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-gradient-to-br from-gray-50 to-blue-50">
        <div className="text-center">
          <div className="mx-auto mb-4 h-16 w-16 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
          <p className="font-medium text-gray-600">Cargando dashboard...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  if (!userProfile) {
    return (
      <div className="flex h-screen items-center justify-center bg-gradient-to-br from-gray-50 to-blue-50">
        <div className="text-center">
          <div className="mx-auto mb-4 h-16 w-16 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
          <p className="font-medium text-gray-600">Cargando perfil...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-col">
      <header className="form-ribbon flex h-16 items-center justify-between border-b border-blue-100 px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <h1 className="font-headline text-2xl font-semibold">Dashboard</h1>
        </div>

        <div className="flex items-center gap-4">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="relative">
                <Bell className="h-5 w-5" />
                {notifications.length > 0 && (
                  <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full bg-red-500" />
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuLabel>Notificaciones</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {notifications.length === 0 ? (
                <div className="px-3 py-4 text-sm text-muted-foreground">
                  No hay notificaciones nuevas.
                </div>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>

        </div>
      </header>

      <main className="flex-1 p-6">
        <div className="mx-auto max-w-7xl space-y-8">
          <Card
            className="border-none bg-gradient-to-r from-blue-50 via-white to-blue-50 shadow-lg"
            data-tour="dashboard-welcome"
          >
            <CardContent className="p-6">
              <div className="flex flex-col items-start justify-between gap-4 md:flex-row md:items-center">
                <div>
                  <h1 className="mb-2 font-headline text-3xl font-bold text-gray-900">
                    Bienvenido de nuevo, {userProfile.name?.split(' ')[0] || 'Usuario'}
                  </h1>
                  <p className="text-gray-600">
                    Resumen completo de tu actividad financiera y metricas clave.
                    {userProfile.role === 'admin' && ' (Modo Administrador)'}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center gap-4 text-sm text-gray-500">
                    <span className="flex items-center gap-1">
                      <User className="h-4 w-4" />
                      {userProfile.role === 'admin' ? 'Administrador' : 'Usuario estandar'}
                    </span>
                    <span className="flex items-center gap-1">
                      <Building className="h-4 w-4" />
                      Usuario activo
                    </span>
                  </div>
                </div>
                <div className="flex flex-col gap-3 sm:flex-row">
                  <Button
                    onClick={() => router.push('/empresas')}
                    className="bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800"
                  >
                    <Building className="mr-2 h-4 w-4" />
                    Gestionar Empresas
                  </Button>
                  <Button variant="outline" onClick={() => router.push('/libro-diario')}>
                    <CreditCard className="mr-2 h-4 w-4" />
                    Ver Transacciones
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          <FirstSteps />

          <ProximoVencimientoHero />

          {showPlanWarning && company?.planExpiresAt ? (
            <Card className="border-amber-200 bg-amber-50">
              <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <div className="rounded-md bg-amber-100 p-2 text-amber-700">
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="font-semibold text-amber-950">
                      {planExpired ? 'Tu plan esta vencido' : 'Tu plan esta por vencer'}
                    </p>
                    <p className="text-sm text-amber-900">
                      {planExpired
                        ? `Vencio el ${formatPlanDate(company.planExpiresAt)}. Renueva para mantener el acceso completo.`
                        : remainingPlanDays === 1
                          ? 'Vence manana. Renueva para evitar interrupciones.'
                          : `Vence en ${remainingPlanDays} dias. Renueva con tiempo para evitar interrupciones.`}
                    </p>
                  </div>
                </div>
                <Button onClick={() => router.push('/pricing')} className="shrink-0">
                  Renovar plan
                </Button>
              </CardContent>
            </Card>
          ) : null}

          <div className="grid grid-cols-1 gap-6 md:grid-cols-3" data-tour="dashboard-metrics">
            <Card className="border-blue-100 bg-blue-50/30 transition-shadow hover:shadow-lg">
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-gray-500">Empresas Activas</p>
                    <p className="mt-2 text-2xl font-bold">
                      {userProfile.companyIds?.length || 0}
                    </p>
                  </div>
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-100">
                    <Building className="h-6 w-6 text-blue-600" />
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-green-100 bg-green-50/30 transition-shadow hover:shadow-lg">
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-gray-500">Transacciones del Mes</p>
                    <p className="mt-2 text-2xl font-bold">
                      {dashboardMetrics.monthlyTransactions}
                    </p>
                  </div>
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-green-100">
                    <CreditCard className="h-6 w-6 text-green-600" />
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-blue-100 bg-blue-50/30 transition-shadow hover:shadow-lg">
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-gray-500">Crecimiento</p>
                    <p className="mt-2 text-2xl font-bold">
                      {dashboardMetrics.growthPercentage === null
                        ? 'Sin base'
                        : `${dashboardMetrics.growthPercentage >= 0 ? '+' : ''}${dashboardMetrics.growthPercentage.toFixed(1)}%`}
                    </p>
                  </div>
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-purple-100">
                    <TrendingUp className="h-6 w-6 text-purple-600" />
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-5">
            <DashboardValueCard
              title="Cuentas por Cobrar"
              value={formatCurrency(financialSnapshot.receivables)}
              detail={`${financialSnapshot.pendingInvoices} facturas pendientes`}
              tone="blue"
              icon={<ArrowDownCircle className="h-5 w-5" />}
              isSelected={selectedMetric === 'receivables'}
              onClick={() => setSelectedMetric('receivables')}
            />
            <DashboardValueCard
              title="Cuentas por Pagar"
              value={formatCurrency(financialSnapshot.payables)}
              detail={`${financialSnapshot.pendingPurchases} compras pendientes`}
              tone="red"
              icon={<ArrowUpCircle className="h-5 w-5" />}
              isSelected={selectedMetric === 'payables'}
              onClick={() => setSelectedMetric('payables')}
            />
            <DashboardValueCard
              title="Flujo Neto Esperado"
              value={formatCurrency(financialSnapshot.netExpected)}
              detail="Cobros pendientes menos pagos pendientes"
              tone={financialSnapshot.netExpected >= 0 ? 'green' : 'red'}
              icon={<Wallet className="h-5 w-5" />}
              isSelected={selectedMetric === 'netExpected'}
              onClick={() => setSelectedMetric('netExpected')}
            />
            <DashboardValueCard
              title="Cobrado este Mes"
              value={formatCurrency(financialSnapshot.monthCollections)}
              detail="Cobros registrados no reversados"
              tone="green"
              icon={<TrendingUp className="h-5 w-5" />}
              isSelected={selectedMetric === 'monthCollections'}
              onClick={() => setSelectedMetric('monthCollections')}
            />
            <DashboardValueCard
              title="Pagado este Mes"
              value={formatCurrency(financialSnapshot.monthPayments)}
              detail="Pagos registrados no reversados"
              tone="amber"
              icon={<CreditCard className="h-5 w-5" />}
              isSelected={selectedMetric === 'monthPayments'}
              onClick={() => setSelectedMetric('monthPayments')}
            />
          </div>

          <StatsCards
            stats={monthlyStats}
            isLoading={isDashboardSummaryLoading}
            selectedMetric={selectedMetric}
            onSelectMetric={setSelectedMetric}
          />

          <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-2">
            <DashboardMetricChart data={monthlyChart} selectedMetric={selectedMetric} />
            <div>
              <RecentTransactions
                transactions={recentTransactions}
                isLoading={isDashboardSummaryLoading}
              />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function DashboardValueCard({
  title,
  value,
  detail,
  icon,
  tone,
  isSelected = false,
  onClick,
}: {
  title: string;
  value: string;
  detail: string;
  icon: ReactNode;
  tone: 'blue' | 'green' | 'red' | 'amber';
  isSelected?: boolean;
  onClick?: () => void;
}) {
  const toneClass = {
    blue: 'bg-blue-50 text-blue-700',
    green: 'bg-green-50 text-green-700',
    red: 'bg-red-50 text-red-700',
    amber: 'bg-amber-50 text-amber-700',
  }[tone];
  const cardToneClass = {
    blue: 'border-blue-100 bg-blue-50/30',
    green: 'border-green-100 bg-green-50/30',
    red: 'border-red-100 bg-red-50/30',
    amber: 'border-amber-100 bg-amber-50/30',
  }[tone];

  return (
    <Card
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onClick?.();
        }
      }}
      className={`${cardToneClass} transition ${
        isSelected ? 'ring-2 ring-blue-500 ring-offset-2' : 'hover:shadow-lg'
      }`}
    >
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-muted-foreground">{title}</p>
            <p className="mt-2 text-2xl font-bold text-foreground">{value}</p>
          </div>
          <div className={`rounded-md p-2 ${toneClass}`}>{icon}</div>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">{detail}</p>
      </CardContent>
    </Card>
  );
}
