'use client';

import { useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { collection, query } from 'firebase/firestore';
import { useAuth } from '@/contexts/auth-context';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { RecentTransactions } from './recent-transactions';
import { StatsCards } from './stats-cards';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { LogOut, User, Settings, Bell, Building, CreditCard, TrendingUp } from 'lucide-react';
import { useCollection, useFirebase, useMemoFirebase } from '@/firebase';

type JournalEntry = {
  id: string;
  date: string;
  totals?: {
    debe?: number;
    haber?: number;
  };
};

type DashboardMetric = {
  monthlyTransactions: number;
  growthPercentage: number | null;
};

export default function DashboardPage() {
  const { user, userProfile, isLoading, logout } = useAuth();
  const { firestore } = useFirebase();
  const router = useRouter();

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

  const journalEntriesQuery = useMemoFirebase(() => {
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

  const { data: journalEntries } = useCollection<JournalEntry>(journalEntriesQuery);

  const dashboardMetrics = useMemo<DashboardMetric>(() => {
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    const previousMonthDate = new Date(currentYear, currentMonth - 1, 1);
    const previousMonth = previousMonthDate.getMonth();
    const previousYear = previousMonthDate.getFullYear();

    const entries = journalEntries ?? [];

    const currentMonthEntries = entries.filter((entry) => {
      if (!entry.date) return false;
      const entryDate = new Date(`${entry.date}T00:00:00`);
      return (
        !Number.isNaN(entryDate.getTime()) &&
        entryDate.getMonth() === currentMonth &&
        entryDate.getFullYear() === currentYear
      );
    });

    const previousMonthEntries = entries.filter((entry) => {
      if (!entry.date) return false;
      const entryDate = new Date(`${entry.date}T00:00:00`);
      return (
        !Number.isNaN(entryDate.getTime()) &&
        entryDate.getMonth() === previousMonth &&
        entryDate.getFullYear() === previousYear
      );
    });

    const currentMonthVolume = currentMonthEntries.reduce(
      (sum, entry) => sum + Number(entry.totals?.haber ?? 0),
      0
    );
    const previousMonthVolume = previousMonthEntries.reduce(
      (sum, entry) => sum + Number(entry.totals?.haber ?? 0),
      0
    );

    let growthPercentage: number | null = null;
    if (previousMonthVolume > 0) {
      growthPercentage =
        ((currentMonthVolume - previousMonthVolume) / previousMonthVolume) * 100;
    } else if (currentMonthVolume > 0) {
      growthPercentage = 100;
    }

    return {
      monthlyTransactions: currentMonthEntries.length,
      growthPercentage,
    };
  }, [journalEntries]);

  const notifications = useMemo(() => [], []);

  const handleLogout = async () => {
    try {
      await logout();
    } catch (error) {
      console.error('Error al cerrar sesión:', error);
    }
  };

  const getInitials = (name: string) =>
    name
      .split(' ')
      .map((part) => part[0])
      .join('')
      .toUpperCase()
      .substring(0, 2);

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
    <div className="flex h-full flex-col">
      <header className="flex h-16 items-center justify-between border-b bg-card px-6">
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

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="relative h-10 w-10 rounded-full">
                <Avatar className="h-10 w-10 border-2 border-blue-100">
                  <AvatarImage src={user.photoURL || ''} alt={userProfile.name} />
                  <AvatarFallback className="bg-gradient-to-r from-blue-500 to-blue-600 font-semibold text-white">
                    {userProfile.name ? getInitials(userProfile.name) : 'CF'}
                  </AvatarFallback>
                </Avatar>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-56" align="end" forceMount>
              <DropdownMenuLabel className="font-normal">
                <div className="flex flex-col space-y-1">
                  <p className="text-sm font-medium leading-none">
                    {userProfile.name || 'Usuario'}
                  </p>
                  <p className="text-xs leading-none text-gray-500">
                    {userProfile.email || user.email || 'No disponible'}
                  </p>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => router.push('/profile')}>
                <User className="mr-2 h-4 w-4" />
                <span>Perfil</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => router.push('/settings')}>
                <Settings className="mr-2 h-4 w-4" />
                <span>Configuración</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={handleLogout}
                className="text-red-600 focus:text-red-600"
              >
                <LogOut className="mr-2 h-4 w-4" />
                <span>Cerrar Sesión</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-7xl space-y-8">
          <Card
            className="border-none bg-gradient-to-r from-blue-50 via-white to-blue-50 shadow-lg"
            data-tour="dashboard-welcome"
          >
            <CardContent className="p-6">
              <div className="flex flex-col items-start justify-between gap-4 md:flex-row md:items-center">
                <div>
                  <h1 className="mb-2 font-headline text-3xl font-bold text-gray-900">
                    ¡Bienvenido de nuevo, {userProfile.name?.split(' ')[0] || 'Usuario'}!
                  </h1>
                  <p className="text-gray-600">
                    Resumen completo de tu actividad financiera y métricas clave.
                    {userProfile.role === 'admin' && ' (Modo Administrador)'}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center gap-4 text-sm text-gray-500">
                    <span className="flex items-center gap-1">
                      <User className="h-4 w-4" />
                      {userProfile.role === 'admin' ? 'Administrador' : 'Usuario Estándar'}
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
                  <Button variant="outline" onClick={() => router.push('/transactions')}>
                    <CreditCard className="mr-2 h-4 w-4" />
                    Ver Transacciones
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-3" data-tour="dashboard-metrics">
            <Card className="transition-shadow hover:shadow-lg">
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

            <Card className="transition-shadow hover:shadow-lg">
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

            <Card className="transition-shadow hover:shadow-lg">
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

          <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
            <div className="space-y-8">
              <StatsCards />
            </div>
            <div>
              <RecentTransactions />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
