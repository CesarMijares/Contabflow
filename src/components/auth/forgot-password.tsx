'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, Mail } from 'lucide-react';
import { sendPasswordResetEmail } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Logo } from '@/components/icons/logo';

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSuccess(false);

    try {
      if (!email) {
        throw new Error('Por favor, ingresa tu correo electrónico');
      }

      if (!email.includes('@')) {
        throw new Error('Por favor, ingresa un correo válido');
      }

      await sendPasswordResetEmail(auth, email);
      setSuccess(true);
    } catch (error: any) {
      if (error.code === 'auth/invalid-email') {
        setError('El correo electrónico no es válido.');
      } else if (error.code === 'auth/user-not-found') {
        setError('No existe una cuenta con este correo.');
      } else if (error.code === 'auth/too-many-requests') {
        setError('Demasiados intentos. Intenta más tarde.');
      } else if (error.code === 'auth/network-request-failed') {
        setError('Error de conexión. Verifica tu internet.');
      } else {
        setError(error.message || 'Error al enviar el correo de recuperaciÃ³n.');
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
              Recuperación de acceso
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
            {success ? 'Correo enviado' : 'Recuperar contraseña'}
          </CardTitle>
          <CardDescription className="max-w-md text-base leading-7 text-slate-600">
            {success
              ? 'Revisa tu bandeja de entrada y sigue el enlace para restablecer tu contraseña.'
              : 'Ingresa tu correo y te enviaremos un enlace para restablecer tu acceso.'}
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

        {success && (
          <div className="flex items-start gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-700">
            <CheckCircle2 className="mt-0.5 h-5 w-5 flex-shrink-0" />
            <span className="text-sm leading-6">
              Correo enviado correctamente. Revisa tu bandeja de entrada y sigue las instrucciones para continuar.
            </span>
          </div>
        )}

        {!success && (
          <form onSubmit={handleSubmit} className="space-y-5">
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
                  className="h-12 rounded-md border-slate-200 bg-slate-50 pl-10 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white"
                />
              </div>
            </div>

            <Button
              type="submit"
              className="h-12 w-full rounded-md bg-blue-600 text-base font-semibold text-white shadow-[0_12px_30px_rgba(37,99,235,0.28)] transition hover:bg-blue-700"
              disabled={loading}
            >
              {loading ? (
                <span className="flex items-center justify-center">
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                  Enviando correo...
                </span>
              ) : (
                'Enviar enlace de recuperación'
              )}
            </Button>
          </form>
        )}

        <div className="border-t border-slate-100 pt-5">
          <Link href="/login">
            <Button
              variant="outline"
              className="h-12 w-full rounded-md border-slate-200 bg-white text-base font-medium text-slate-700 transition hover:bg-slate-50"
              disabled={loading}
            >
              <ArrowLeft className="mr-2 h-5 w-5" />
              Volver al inicio de sesión
            </Button>
          </Link>
        </div>

        <div className="text-center">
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

