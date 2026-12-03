'use client';

import { routeAfterLogin, useAuth } from '@/contexts/auth-context';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, Eye, EyeOff, Loader2, Lock, Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Logo } from '@/components/icons/logo';

export function LoginForm() {
  const { login, loginWithGoogle } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const router = useRouter();

  useEffect(() => {
    setLoading(false);
    setError('');
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      if (!email || !password) {
        throw new Error('Por favor, completa todos los campos');
      }

      if (!email.includes('@')) {
        throw new Error('Por favor, ingresa un correo válido');
      }

      const access = await login(email, password);
      router.replace(routeAfterLogin(access));
    } catch (error: any) {
      if (error.code === 'EMAIL_NOT_VERIFIED') {
        setError(`${error.message} Te reenviamos el enlace; revisa también la carpeta de spam.`);
      } else if (error.code === 'auth/invalid-credential') {
        setError('Correo o contraseña incorrectos');
      } else if (error.code === 'auth/too-many-requests') {
        setError('Demasiados intentos. Intenta más tarde');
      } else if (error.code === 'auth/user-not-found') {
        setError('No existe una cuenta con este correo');
      } else if (error.code === 'auth/wrong-password') {
        setError('Contraseña incorrecta');
      } else if (error.code === 'auth/user-disabled') {
        setError('Esta cuenta ha sido deshabilitada');
      } else if (error.code === 'auth/network-request-failed') {
        setError('Error de conexión. Verifica tu internet');
      } else {
        setError(error.message || 'Error al iniciar sesión');
      }

      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setLoading(true);
    setError('');

    try {
      const access = await loginWithGoogle();
      router.replace(routeAfterLogin(access));
    } catch (error: any) {
      if (error.code === 'NOT_REGISTERED') {
        router.replace('/signup?motivo=no-registrado');
        return;
      } else if (error.code === 'auth/popup-closed-by-user') {
        setError('Se cerró la ventana de Google antes de completar el acceso.');
      } else if (error.code === 'auth/popup-blocked') {
        setError('El navegador bloqueó la ventana emergente de Google.');
      } else if (error.code === 'auth/cancelled-popup-request') {
        setError('La solicitud de acceso con Google fue cancelada.');
      } else {
        setError(error.message || 'No se pudo iniciar sesión con Google.');
      }
      setLoading(false);
    }
  };

  return (
    <Card className="max-h-[calc(100vh-2rem)] overflow-hidden border border-slate-200/80 bg-white/92 shadow-[0_24px_70px_rgba(15,23,42,0.14)] backdrop-blur-sm">
      <CardHeader className="space-y-4 border-b border-slate-100 px-6 pb-5 pt-6 sm:px-8">
        <div className="space-y-2">
          <Logo className="w-full max-w-[200px]" width={200} height={76} priority />
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
            Acceso seguro
          </p>
        </div>

        <div className="space-y-2">
          <CardTitle className="text-3xl font-semibold tracking-tight text-slate-950">
            Iniciar sesión
          </CardTitle>
          <CardDescription className="max-w-md text-base leading-6 text-slate-600">
            Ingresa con tu correo corporativo para continuar con tu operación financiera.
          </CardDescription>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 px-6 py-5 sm:px-8">
        {error && (
          <div className="flex items-start gap-3 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-red-700">
            <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0" />
            <span className="text-sm leading-6">{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email" className="text-sm font-medium text-slate-700">
              Correo electrónico
            </Label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400" />
              <Input
                id="email"
                type="email"
                placeholder="nombre@empresa.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                disabled={loading}
                className="h-11 rounded-md border-slate-200 bg-slate-50 pl-10 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="password" className="text-sm font-medium text-slate-700">
                Contraseña
              </Label>
              <Link
                href="/forgot-password"
                className="text-sm font-medium text-blue-600 transition-colors hover:text-blue-700"
              >
                ¿Olvidaste tu contraseña?
              </Link>
            </div>

            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400" />
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                placeholder="Ingresa tu contraseña"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                disabled={loading}
                className="h-11 rounded-md border-slate-200 bg-slate-50 pl-10 pr-11 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-slate-400 transition-colors hover:text-slate-600"
                disabled={loading}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              >
                {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
          </div>

          <Button
            type="submit"
            className="h-11 w-full rounded-md bg-blue-600 text-base font-semibold text-white shadow-[0_12px_30px_rgba(37,99,235,0.28)] transition hover:bg-blue-700"
            disabled={loading}
          >
            {loading ? (
              <span className="flex items-center justify-center">
                <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                Iniciando sesión...
              </span>
            ) : (
              'Iniciar sesión'
            )}
          </Button>
        </form>

        <div className="relative py-1">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-slate-200" />
          </div>
          <div className="relative flex justify-center">
            <span className="bg-white px-3 text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
              Continuar con
            </span>
          </div>
        </div>

        <Button
          variant="outline"
          className="h-11 w-full rounded-md border-slate-200 bg-white text-base font-medium text-slate-700 transition hover:bg-slate-50"
          disabled={loading}
          type="button"
          onClick={handleGoogleLogin}
        >
          <svg className="mr-3 h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
          </svg>
          Google
        </Button>

        <div className="border-t border-slate-100 pt-4 text-center">
          <p className="text-sm text-slate-600">
            ¿No tienes una cuenta?{' '}
            <Link href="/signup" className="font-semibold text-blue-600 transition-colors hover:text-blue-700">
              Regístrate
            </Link>
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

