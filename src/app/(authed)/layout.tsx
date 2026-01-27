'use client';

import { SidebarProvider, SidebarInset } from '@/components/ui/sidebar';
import { MainSidebar } from '@/components/layout/main-sidebar';
import { Button } from '@/components/ui/button';
import { Bell, HelpCircle, Calendar, Clock } from 'lucide-react';
import { ProveedoresProvider } from '@/contexts/proveedores-context';
import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useInactivityTimeout } from '@/hooks/use-inactivity-timeout';
import { LockScreen } from '@/components/auth/lock-screen';
import { useRouter } from 'next/navigation';
import { useDoc, useFirebase, useMemoFirebase } from '@/firebase';
import { doc, getDoc } from 'firebase/firestore';
import { Skeleton } from '@/components/ui/skeleton';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { LogOut, User, Settings, Shield, CreditCard, TrendingUp } from 'lucide-react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { auth, db } from '@/lib/firebase';

type Company = {
  id: string;
  name: string;
  plan: string;
};

export default function AuthedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [currentDateTime, setCurrentDateTime] = useState<Date | null>(null);
  const [isLocked, setIsLocked] = useState(false);
  const [userProfile, setUserProfile] = useState<any>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const router = useRouter();

  const { firestore } = useFirebase();

  // Verificar autenticación y obtener perfil del usuario
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        try {
          // Obtener perfil del usuario desde Firestore
          const userDoc = doc(db, 'users', user.uid);
          const userSnap = await getDoc(userDoc);
          
          if (userSnap.exists()) {
            setUserProfile({ 
              ...userSnap.data(), 
              email: user.email,
              uid: user.uid 
            });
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
      setAuthLoading(false);
    });

    return () => unsubscribe();
  }, [router]);

  const companyDocRef = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return doc(firestore, 'companies', userProfile.activeCompanyId);
  }, [firestore, userProfile?.activeCompanyId]);

  const { data: company, isLoading: isCompanyLoading } = useDoc<Company>(companyDocRef);

  const handleTimeout = () => {
    setIsLocked(true);
  };

  const handleUnlock = () => {
    setIsLocked(false);
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      router.push('/login');
    } catch (error) {
      console.error('Error al cerrar sesión:', error);
    }
  };

  useInactivityTimeout(handleTimeout, 10 * 60 * 1000); // 10 minutos

  useEffect(() => {
    setCurrentDateTime(new Date());
    const timer = setInterval(() => {
      setCurrentDateTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Función para obtener iniciales del nombre
  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map(part => part[0])
      .join('')
      .toUpperCase()
      .substring(0, 2);
  };

  // Estado de carga
  if (authLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-gradient-to-br from-gray-50 to-blue-50">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-gray-600 font-medium">Cargando aplicación...</p>
        </div>
      </div>
    );
  }

  return (
    <ProveedoresProvider>
      <SidebarProvider>
        <MainSidebar />
        <SidebarInset>
          <div className="flex flex-col min-h-screen">
            {isLocked && <LockScreen onUnlock={handleUnlock} />}
            <header className="sticky top-0 z-10 flex h-16 items-center justify-between border-b bg-background/80 px-4 backdrop-blur-sm sm:gap-4 sm:px-6">
              {/* Sección izquierda: Fecha y hora */}
              <div className="hidden items-center gap-4 text-sm text-muted-foreground lg:flex">
                {currentDateTime && (
                  <>
                    <div className="flex items-center gap-2">
                      <Calendar className="h-4 w-4" />
                      <span className="font-medium text-foreground">
                        {format(currentDateTime, 'PPP', { locale: es })}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4" />
                      <span className="font-medium text-foreground">
                        {format(currentDateTime, 'hh:mm:ss a', {
                          locale: es,
                        })}
                      </span>
                    </div>
                  </>
                )}
              </div>

              {/* Sección derecha: Plan y acciones */}
              <div className="flex items-center gap-2">
                <div className="hidden text-sm capitalize text-muted-foreground sm:block">
                  Plan Actual:{' '}
                  {isCompanyLoading ? (
                    <Skeleton className="inline-block h-4 w-12" />
                  ) : (
                    <span className="font-semibold text-foreground">
                      {company?.plan || 'Básico'}
                    </span>
                  )}
                </div>
                
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 rounded-full"
                  onClick={() => router.push('/help')}
                >
                  <HelpCircle className="h-5 w-5" />
                </Button>
                
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="relative h-8 w-8 rounded-full"
                    >
                      <Bell className="h-5 w-5" />
                      <div className="absolute right-0 top-0 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-xs font-bold text-white">
                        3
                      </div>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent className="w-80" align="end">
                    <DropdownMenuLabel>Notificaciones</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="flex flex-col items-start gap-1">
                      <div className="font-semibold">Factura vencida</div>
                      <div className="text-xs text-muted-foreground">
                        Factura #001-234 vence hoy
                      </div>
                    </DropdownMenuItem>
                    <DropdownMenuItem className="flex flex-col items-start gap-1">
                      <div className="font-semibold">
                        Conciliación pendiente
                      </div>
                      <div className="text-xs text-muted-foreground">
                        5 movimientos sin conciliar
                      </div>
                    </DropdownMenuItem>
                    <DropdownMenuItem className="flex flex-col items-start gap-1">
                      <div className="font-semibold">Cierre mensual</div>
                      <div className="text-xs text-muted-foreground">
                        El periodo Dic-2024 está listo para cerrar
                      </div>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem 
                      className="justify-center text-primary hover:!text-primary"
                      onClick={() => router.push('/notifications')}
                    >
                      Ver todas las notificaciones
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>

                {/* UserNav mejorado con autenticación */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" className="relative h-10 w-10 rounded-full">
                      <Avatar className="h-8 w-8">
                        <AvatarImage src={userProfile?.photoURL || ''} alt={userProfile?.name} />
                        <AvatarFallback 
                          className="bg-gradient-to-r from-blue-500 to-blue-600 text-white text-xs font-semibold"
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
                        <p className="text-xs leading-none text-muted-foreground">
                          {userProfile?.email || 'No disponible'}
                        </p>
                        <div className="flex items-center gap-2 pt-1">
                          <Shield className="h-3 w-3" />
                          <span className="text-xs text-muted-foreground">
                            {userProfile?.role === 'admin' ? 'Administrador' : 'Usuario'}
                          </span>
                        </div>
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
                    <DropdownMenuItem onClick={() => router.push('/billing')}>
                      <CreditCard className="mr-2 h-4 w-4" />
                      <span>Facturación</span>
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
            
            {/* Contenido principal */}
            <main className="flex-1">
              {children}
            </main>
            
            {/* Footer informativo (opcional) */}
            <footer className="border-t bg-background/50 py-3 px-6">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <div className="flex items-center gap-4">
                  <span>ContabFlow v1.0</span>
                  <span className="hidden sm:inline">•</span>
                  <span className="hidden sm:inline">
                    Último acceso: {userProfile?.lastLoginAt ? 
                      new Date(userProfile.lastLoginAt).toLocaleDateString('es-ES') : 'N/A'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-3 w-3" />
                  <span>Sistema activo</span>
                </div>
              </div>
            </footer>
          </div>
        </SidebarInset>
      </SidebarProvider>
    </ProveedoresProvider>
  );
}
