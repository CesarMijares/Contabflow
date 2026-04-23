'use client';

import { useAuth } from '@/contexts/auth-context';
import { useState } from 'react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowLeft, Eye, EyeOff, Loader2, Lock, Mail, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { signupSchema } from '@/lib/schemas';
import { Logo } from '@/components/icons/logo';

type SignupFormValues = z.infer<typeof signupSchema>;

export default function SignupForm() {
  const { signup, loginWithGoogle } = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SignupFormValues>({
    resolver: zodResolver(signupSchema),
    defaultValues: {
      name: '',
      email: '',
      password: '',
    },
  });

  const onSubmit = async (data: SignupFormValues) => {
    try {
      setError('');
      setLoading(true);

      if (!data.name || !data.email || !data.password) {
        throw new Error('Por favor, completa todos los campos');
      }

      if (!data.email.includes('@')) {
        throw new Error('Por favor, ingresa un correo válido');
      }

      if (data.password.length < 6) {
        throw new Error('La contraseña debe tener al menos 6 caracteres');
      }

      await signup(data.name, data.email, data.password);
      router.replace('/dashboard');
    } catch (error: any) {
      if (error.code === 'auth/email-already-in-use') {
        setError('Este correo ya está registrado. ¿Olvidaste tu contraseña?');
      } else if (error.code === 'auth/invalid-email') {
        setError('El correo electrónico no es válido.');
      } else if (error.code === 'auth/weak-password') {
        setError('La contraseña es demasiado débil. Debe tener al menos 6 caracteres.');
      } else if (error.code === 'auth/operation-not-allowed') {
        setError('El registro con email y contraseña no está habilitado.');
      } else if (error.code === 'auth/network-request-failed') {
        setError('Error de conexión. Verifica tu internet.');
      } else if (error.code === 'auth/too-many-requests') {
        setError('Demasiados intentos. Intenta más tarde.');
      } else {
        setError(error.message || 'Error al crear la cuenta.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignup = async () => {
    setLoading(true);
    setError('');

    try {
      await loginWithGoogle();
      router.replace('/dashboard');
    } catch (error: any) {
      if (error.code === 'auth/popup-closed-by-user') {
        setError('Se cerró la ventana de Google antes de completar el acceso.');
      } else if (error.code === 'auth/popup-blocked') {
        setError('El navegador bloqueó la ventana emergente de Google.');
      } else if (error.code === 'auth/cancelled-popup-request') {
        setError('La solicitud de acceso con Google fue cancelada.');
      } else {
        setError(error.message || 'No se pudo continuar con Google.');
      }
      setLoading(false);
    }
  };

  return (
    <Card className="overflow-hidden border border-slate-200/80 bg-white/92 shadow-[0_24px_70px_rgba(15,23,42,0.14)] backdrop-blur-sm">
      <CardHeader className="space-y-6 border-b border-slate-100 px-6 pb-8 pt-7 sm:px-8">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-3">
            <Logo className="w-full max-w-[230px]" width={230} height={88} priority />
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
              Alta de cuenta
            </p>
          </div>

          <Link
            href="/login"
            className="hidden items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 sm:inline-flex"
          >
            <ArrowLeft className="h-4 w-4" />
            Volver
          </Link>
        </div>

        <div className="space-y-2">
          <CardTitle className="text-3xl font-semibold tracking-tight text-slate-950">
            Crear cuenta
          </CardTitle>
          <CardDescription className="max-w-md text-base leading-7 text-slate-600">
            Configura tu acceso para empezar a trabajar con tu operación contable en un solo lugar.
          </CardDescription>
        </div>
      </CardHeader>

      <CardContent className="space-y-6 px-6 py-7 sm:px-8">
        <div className="sm:hidden">
          <Link
            href="/login"
            className="inline-flex items-center gap-2 text-sm font-medium text-blue-600 transition-colors hover:text-blue-700"
          >
            <ArrowLeft className="h-4 w-4" />
            Volver al inicio de sesión
          </Link>
        </div>

        {error && (
          <div className="flex items-start gap-3 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-red-700">
            <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0" />
            <span className="text-sm leading-6">{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="name" className="text-sm font-medium text-slate-700">
              Nombre
            </Label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400" />
              <Input
                id="name"
                type="text"
                placeholder="Nombre y apellido"
                className="h-12 rounded-md border-slate-200 bg-slate-50 pl-10 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white"
                disabled={loading}
                {...register('name')}
              />
            </div>
            {errors.name && <p className="text-sm text-red-600">{errors.name.message}</p>}
          </div>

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
                className="h-12 rounded-md border-slate-200 bg-slate-50 pl-10 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white"
                disabled={loading}
                {...register('email')}
              />
            </div>
            {errors.email && <p className="text-sm text-red-600">{errors.email.message}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="password" className="text-sm font-medium text-slate-700">
              Contraseña
            </Label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400" />
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                placeholder="Mínimo 6 caracteres"
                className="h-12 rounded-md border-slate-200 bg-slate-50 pl-10 pr-11 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white"
                disabled={loading}
                {...register('password')}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-0 top-0 flex h-12 w-11 items-center justify-center text-slate-400 transition-colors hover:text-slate-600"
                disabled={loading}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              >
                {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>
            {errors.password && <p className="text-sm text-red-600">{errors.password.message}</p>}
            <p className="text-xs text-slate-500">Usa una contraseña de al menos 6 caracteres.</p>
          </div>

          <Button
            type="submit"
            className="h-12 w-full rounded-md bg-blue-600 text-base font-semibold text-white shadow-[0_12px_30px_rgba(37,99,235,0.28)] transition hover:bg-blue-700"
            disabled={loading}
          >
            {loading ? (
              <span className="flex items-center justify-center">
                <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                Creando cuenta...
              </span>
            ) : (
              'Crear cuenta'
            )}
          </Button>
        </form>

        <div className="relative py-1">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-slate-200" />
          </div>
          <div className="relative flex justify-center">
            <span className="bg-white px-3 text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">
              Registrarse con
            </span>
          </div>
        </div>

        <Button
          variant="outline"
          className="h-12 w-full rounded-md border-slate-200 bg-white text-base font-medium text-slate-700 transition hover:bg-slate-50"
          disabled={loading}
          type="button"
          onClick={handleGoogleSignup}
        >
          <svg className="mr-3 h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
          </svg>
          Google
        </Button>

        <div className="border-t border-slate-100 pt-5 text-center">
          <p className="text-sm text-slate-600">
            ¿Ya tienes una cuenta?{' '}
            <Link href="/login" className="font-semibold text-blue-600 transition-colors hover:text-blue-700">
              Inicia sesión
            </Link>
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

