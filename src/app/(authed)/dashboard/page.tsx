// src/app/dashboard/page.tsx - Versión actualizada

'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { RecentTransactions } from './recent-transactions';
import { StatsCards } from './stats-cards';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { LogOut, User, Settings, Bell, Building, CreditCard, TrendingUp } from 'lucide-react';

export default function DashboardPage() {
  const { user, userProfile, isLoading, logout } = useAuth();
  const router = useRouter();

  useEffect(() => {
    // Si está cargando, esperar
    if (isLoading) return;

    // Si no hay usuario, redirigir al login
    if (!user) {
      console.log('❌ No hay usuario, redirigiendo al login');
      router.push('/login');
      return;
    }

    // Si hay usuario pero no perfil, esperar un poco más o crear perfil básico
    if (!userProfile) {
      console.log('⚠️ Usuario sin perfil, esperando...');
      // No redirigir inmediatamente, dar tiempo a que cargue
      return;
    }

    console.log('✅ Usuario y perfil cargados:', { user: user.email, profile: userProfile });
  }, [user, userProfile, isLoading, router]);

  const handleLogout = async () => {
    try {
      await logout();
    } catch (error) {
      console.error('Error al cerrar sesión:', error);
    }
  };

  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map(part => part[0])
      .join('')
      .toUpperCase()
      .substring(0, 2);
  };

  // Mostrar loading mientras carga
  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-gradient-to-br from-gray-50 to-blue-50">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-gray-600 font-medium">Cargando dashboard...</p>
        </div>
      </div>
    );
  }

  // Si no hay usuario después de cargar, no mostrar nada (redirigirá)
  if (!user) {
    return null;
  }

  // Si hay usuario pero no perfil, mostrar mensaje
  if (!userProfile) {
    return (
      <div className="flex h-screen items-center justify-center bg-gradient-to-br from-gray-50 to-blue-50">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-gray-600 font-medium">Cargando perfil...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <header className="flex h-16 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <h1 className="font-headline text-2xl font-semibold">Dashboard</h1>
        </div>
        
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" className="relative">
            <Bell className="h-5 w-5" />
            <span className="absolute -top-1 -right-1 h-3 w-3 rounded-full bg-red-500"></span>
          </Button>
          
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="relative h-10 w-10 rounded-full">
                <Avatar className="h-10 w-10 border-2 border-blue-100">
                  <AvatarImage src={user?.photoURL || ''} alt={userProfile?.name} />
                  <AvatarFallback 
                    className="bg-gradient-to-r from-blue-500 to-blue-600 text-white font-semibold"
                  >
                    {userProfile?.name ? getInitials(userProfile.name) : 'CF'}
                  </AvatarFallback>
                </Avatar>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-56" align="end" forceMount>
              <DropdownMenuLabel className="font-normal">
                <div className="flex flex-col space-y-1">
                  <p className="text-sm font-medium leading-none">{userProfile?.name || 'Usuario'}</p>
                  <p className="text-xs leading-none text-gray-500">
                    {userProfile?.email || user?.email || 'No disponible'}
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
              <DropdownMenuItem onClick={handleLogout} className="text-red-600 focus:text-red-600">
                <LogOut className="mr-2 h-4 w-4" />
                <span>Cerrar Sesión</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      
      {/* Main Content */}
      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-7xl space-y-8">
          {/* Welcome Card */}
          <Card className="border-none shadow-lg bg-gradient-to-r from-blue-50 via-white to-blue-50">
            <CardContent className="p-6">
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                  <h1 className="font-headline text-3xl font-bold text-gray-900 mb-2">
                    ¡Bienvenido de nuevo, {userProfile?.name?.split(' ')[0] || 'Usuario'}!
                  </h1>
                  <p className="text-gray-600">
                    Resumen completo de tu actividad financiera y métricas clave.
                    {userProfile?.role === 'admin' && ' (Modo Administrador)'}
                  </p>
                  <div className="flex flex-wrap items-center gap-4 mt-4 text-sm text-gray-500">
                    <span className="flex items-center gap-1">
                      <User className="h-4 w-4" />
                      {userProfile?.role === 'admin' ? 'Administrador' : 'Usuario Estándar'}
                    </span>
                    <span className="flex items-center gap-1">
                      <Building className="h-4 w-4" />
                      Usuario activo
                    </span>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-3">
                  <Button 
                    onClick={() => router.push('/empresas')}
                    className="bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800"
                  >
                    <Building className="mr-2 h-4 w-4" />
                    Gestionar Empresas
                  </Button>
                  <Button 
                    variant="outline"
                    onClick={() => router.push('/transactions')}
                  >
                    <CreditCard className="mr-2 h-4 w-4" />
                    Ver Transacciones
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Quick Stats */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <Card className="hover:shadow-lg transition-shadow">
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-gray-500">Empresas Activas</p>
                    <p className="text-2xl font-bold mt-2">{userProfile?.companyIds?.length || 0}</p>
                  </div>
                  <div className="h-12 w-12 rounded-full bg-blue-100 flex items-center justify-center">
                    <Building className="h-6 w-6 text-blue-600" />
                  </div>
                </div>
              </CardContent>
            </Card>
            
            <Card className="hover:shadow-lg transition-shadow">
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-gray-500">Transacciones del Mes</p>
                    <p className="text-2xl font-bold mt-2">24</p>
                  </div>
                  <div className="h-12 w-12 rounded-full bg-green-100 flex items-center justify-center">
                    <CreditCard className="h-6 w-6 text-green-600" />
                  </div>
                </div>
              </CardContent>
            </Card>
            
            <Card className="hover:shadow-lg transition-shadow">
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-gray-500">Crecimiento</p>
                    <p className="text-2xl font-bold mt-2">+12.5%</p>
                  </div>
                  <div className="h-12 w-12 rounded-full bg-purple-100 flex items-center justify-center">
                    <TrendingUp className="h-6 w-6 text-purple-600" />
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Stats Cards & Recent Transactions */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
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