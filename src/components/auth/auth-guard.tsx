'use client';

import { useAuth } from '@/contexts/auth-context';
import { useRouter } from 'next/navigation';
import { useEffect, ReactNode } from 'react';
import { Logo } from '../icons/logo';
import { useToast } from '@/hooks/use-toast';

const LoadingScreen = () => (
  <div className="flex h-screen w-full flex-col items-center justify-center gap-4 bg-background">
    <Logo className="h-12 w-12 animate-pulse text-primary" />
    <p className="text-muted-foreground">Verificando tu perfil...</p>
  </div>
);

export function AuthGuard({ children }: { children: ReactNode }) {
  const { user, userProfile, isLoading, logout } = useAuth();
  const router = useRouter();
  const { toast } = useToast();

  useEffect(() => {
    // Wait until the initial authentication and profile loading is finished
    if (isLoading) {
      return;
    }

    // 1. If there is no user, redirect to login
    if (!user) {
      router.replace('/login');
      return;
    }
    
    // 2. If user is authenticated, but we couldn't find a profile (error state)
    if (!userProfile) {
      toast({
        variant: 'destructive',
        title: 'Error Crítico de Perfil',
        description: 'No se pudo encontrar un perfil para el usuario autenticado. Se cerrará la sesión.',
      });
      logout();
      return;
    }
    
    // 3. If the user has a profile but no active company, redirect to the company wizard
    if (!userProfile.activeCompanyId) {
      router.replace('/company');
      return;
    }

    // 4. If the user has an active company but tries to access the wizard, redirect to dashboard
    if (userProfile.activeCompanyId && window.location.pathname.startsWith('/company')) {
        router.replace('/dashboard');
        return;
    }

  }, [isLoading, user, userProfile, router, logout, toast]);
  
  // While loading, show the loading screen
  if (isLoading) {
    return <LoadingScreen />;
  }

  // If the user is authenticated and has an active company, they can see the page content.
  if (user && userProfile && userProfile.activeCompanyId) {
    return <>{children}</>;
  }

  // Fallback loading screen while redirects are happening.
  return <LoadingScreen />;
}
