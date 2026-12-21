'use client';

import { useAuth } from '@/contexts/auth-context';
import { useRouter } from 'next/navigation';
import { useEffect, ReactNode, useState } from 'react';
import { Logo } from '../icons/logo';
import { useToast } from '@/hooks/use-toast';
import { loginUrlAfterSessionEnd } from '@/lib/safe-next';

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
  const [profileCheckTimeout, setProfileCheckTimeout] = useState(false);

  useEffect(() => {
    // Wait until the initial authentication and profile loading is finished
    if (isLoading) {
      return;
    }

    // 1. If there is no user, redirect to login
    if (!user) {
      router.replace(loginUrlAfterSessionEnd(`${window.location.pathname}${window.location.search}`));
      return;
    }
    
    // 2. If user is authenticated but profile hasn't loaded yet, wait a bit longer
    if (!userProfile && !profileCheckTimeout) {
      // Set a timeout to wait for the profile to load
      const timeout = setTimeout(() => {
        setProfileCheckTimeout(true);
      }, 3000); // Wait 3 seconds before showing error

      return () => clearTimeout(timeout);
    }

    // 3. If we've waited and still no profile, show error
    if (!userProfile && profileCheckTimeout) {
      console.error('❌ No se encontró perfil después de esperar');
      toast({
        variant: 'destructive',
        title: 'Error Crítico de Perfil',
        description: 'No se pudo encontrar un perfil para el usuario autenticado. Se cerrará la sesión.',
      });
      logout();
      return;
    }
    
    // 4. If the user has a profile but no active company, redirect to the company wizard
    if (userProfile && !userProfile.activeCompanyId) {
      router.replace('/company');
      return;
    }

    // 5. If the user has an active company but tries to access the wizard, redirect to dashboard
    if (userProfile?.activeCompanyId && window.location.pathname.startsWith('/company')) {
      router.replace('/dashboard');
      return;
    }

  }, [isLoading, user, userProfile, router, logout, toast, profileCheckTimeout]);
  
  // While loading, show the loading screen
  if (isLoading) {
    return <LoadingScreen />;
  }

  // If user exists but profile is still loading (and we haven't timed out), show loading
  if (user && !userProfile && !profileCheckTimeout) {
    return <LoadingScreen />;
  }

  // If the user is authenticated and has a profile (with or without company), they can see the page content
  if (user && userProfile) {
    return <>{children}</>;
  }

  // Fallback loading screen while redirects are happening
  return <LoadingScreen />;
}
