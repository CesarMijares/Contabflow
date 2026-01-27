// src/app/dashboard/page.tsx
'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { RecentTransactions } from './recent-transactions';
import { StatsCards } from './stats-cards';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { LogOut, User, Settings, Bell } from 'lucide-react';

export default function DashboardPage() {
  const [userProfile, setUserProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        // Obtener perfil del usuario
        try {
          const userDoc = await getDoc(doc(db, 'users', user.uid));
          if (userDoc.exists()) {
            setUserProfile({ ...userDoc.data(), email: user.email });
          } else {
            // Si no hay perfil, redirigir a completar perfil
            router.push('/complete-profile');
          }
        } catch (error) {
          console.error('Error al obtener perfil:', error);
        }
      } else {
        // Si no está autenticado, redirigir al login
        router.push('/login');
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, [router]);

  const handleLogout = async () => {
    try {
      await signOut(auth);
      router.push('/login');
    } catch (error) {
      console.error('Error al cerrar sesión:', error);
    }
  };

  // Función para obtener las iniciales del nombre
  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map(part => part[0])
      .join('')
      .toUpperCase()
      .substring(0, 2);
  };

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-gradient-to-br from-gray-50 to-blue-50">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-gray-600 font-medium">Cargando dashboard...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {/* Header con autenticación */}
      <header className="flex h-16 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <h1 className="font-headline text-2xl font-semibold">Dashboard</h1>
        </div>
        
        <div className="flex items-center gap-4">
          {/* Notificaciones */}
          <Button variant="ghost" size="icon" className="relative">
            <Bell className="h-5 w-5" />
            <span className="absolute -top-1 -right-1 h-3 w-3 rounded-full bg-red-500"></span>
          </Button>
          
          {/* Menú de usuario */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="relative h-10 w-10 rounded-full">
                <Avatar className="h-10 w-10 border-2 border-blue-100">
                  <AvatarImage src={userProfile?.photoURL || ''} alt={userProfile?.name} />
                  <AvatarFallback className="bg-gradient-to-r from-blue-500 to-blue-600 text-white font-semibold">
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
                    {userProfile?.email || 'No disponible'}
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
              <DropdownMenuItem onClick={handleLogout} className="text-red-600">
                <LogOut className="mr-2 h-4 w-4" />
                <span>Cerrar Sesión</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      
      {/* Contenido principal */}
      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-4xl space-y-8">
          {/* Card de bienvenida con info del usuario */}
          <Card className="border-none shadow-lg bg-gradient-to-r from-blue-50 to-white">
            <CardContent className="p-6">
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                  <h1 className="font-headline text-3xl font-bold text-gray-900 mb-2">
                    Bienvenido, {userProfile?.name?.split(' ')[0] || 'Usuario'}!
                  </h1>
                  <p className="text-gray-600">
                    Aquí tienes un resumen de cómo va tu negocio hoy.
                    {userProfile?.role === 'admin' && ' (Modo Administrador)'}
                  </p>
                  <div className="flex items-center gap-4 mt-4 text-sm text-gray-500">
                    <span className="flex items-center gap-1">
                      <User className="h-4 w-4" />
                      {userProfile?.role === 'admin' ? 'Administrador' : 'Usuario'}
                    </span>
                    <span className="flex items-center gap-1">
                      <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                      Miembro desde {userProfile?.createdAt ? 
                        new Date(userProfile.createdAt).toLocaleDateString('es-ES', { 
                          year: 'numeric', 
                          month: 'long', 
                          day: 'numeric' 
                        }) : 'N/A'}
                    </span>
                  </div>
                </div>
                <Button 
                  onClick={() => router.push('/company')} 
                  className="bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800"
                >
                  Gestionar Empresas
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Stats Cards */}
          <StatsCards />
          
          {/* Recent Transactions */}
          <RecentTransactions />
          
          {/* Información adicional del usuario (solo visible en desktop) */}
          <Card className="hidden md:block">
            <CardHeader>
              <CardTitle>Información de tu cuenta</CardTitle>
              <CardDescription>Detalles de tu perfil y configuración</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div className="space-y-2">
                  <p className="font-semibold">Información Personal</p>
                  <div className="space-y-1">
                    <p><span className="text-gray-500">Nombre:</span> {userProfile?.name || 'No especificado'}</p>
                    <p><span className="text-gray-500">Email:</span> {userProfile?.email || 'No especificado'}</p>
                    <p><span className="text-gray-500">Estado:</span> 
                      <span className={`ml-2 px-2 py-1 rounded-full text-xs font-medium ${
                        userProfile?.status === 'active' 
                          ? 'bg-green-100 text-green-800' 
                          : 'bg-yellow-100 text-yellow-800'
                      }`}>
                        {userProfile?.status === 'active' ? 'Activo' : 'Pendiente'}
                      </span>
                    </p>
                  </div>
                </div>
                <div className="space-y-2">
                  <p className="font-semibold">Actividad</p>
                  <div className="space-y-1">
                    <p><span className="text-gray-500">Última actualización:</span> 
                      {userProfile?.updatedAt ? 
                        new Date(userProfile.updatedAt).toLocaleDateString('es-ES') : 'N/A'}
                    </p>
                    <p><span className="text-gray-500">Email verificado:</span> 
                      <span className={`ml-2 px-2 py-1 rounded-full text-xs font-medium ${
                        userProfile?.emailVerified 
                          ? 'bg-green-100 text-green-800' 
                          : 'bg-red-100 text-red-800'
                      }`}>
                        {userProfile?.emailVerified ? 'Sí' : 'No'}
                      </span>
                    </p>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
