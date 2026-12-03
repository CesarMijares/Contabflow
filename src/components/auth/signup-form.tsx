'use client';

import { useAuth } from '@/contexts/auth-context';
import { useState } from 'react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, ArrowLeft, Eye, EyeOff, Loader2, Lock, Mail, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { signupSchema } from '@/lib/schemas';
import { Logo } from '@/components/icons/logo';

type SignupFormValues = z.infer<typeof signupSchema>;

export default function SignupForm() {
  const { signup } = useAuth();
  const searchParams = useSearchParams();
  const noRegistrado = searchParams.get('motivo') === 'no-registrado';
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
      router.replace('/verificar-correo');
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

        {noRegistrado && !error && (
          <div className="flex items-start gap-3 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-amber-800">
            <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0" />
            <span className="text-sm leading-6">
              Ese correo de Google no está registrado en ContabFlow. Crea tu cuenta aquí con el mismo correo, o pide a
              tu empresa que te invite.
            </span>
          </div>
        )}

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

        <p className="text-center text-xs leading-5 text-slate-500">
          Después de crear tu cuenta y confirmar tu correo también podrás entrar con Google usando el mismo correo.
        </p>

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

