'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle2, Loader2, LockKeyhole, MailCheck } from 'lucide-react';
import {
  applyFirebaseActionCode,
  confirmResetPassword,
  verifyFirebaseActionCode,
  verifyResetPasswordCode,
} from '@/lib/firebase-auth-client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Logo } from '@/components/icons/logo';

function FirebaseActionContent() {
  const searchParams = useSearchParams();
  const mode = searchParams.get('mode') || '';
  const oobCode = searchParams.get('oobCode') || '';
  const [status, setStatus] = useState<'loading' | 'ready' | 'success' | 'error'>('loading');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const modeLabel = useMemo(() => {
    if (mode === 'verifyEmail') return 'Verificación de correo';
    if (mode === 'resetPassword') return 'Restablecer contraseña';
    if (mode === 'recoverEmail') return 'Recuperar correo';
    return 'Acción de seguridad';
  }, [mode]);

  useEffect(() => {
    let cancelled = false;

    async function run() {
      if (!oobCode) {
        setStatus('error');
        setMessage('El enlace no incluye un código válido de Firebase.');
        return;
      }

      try {
        if (mode === 'verifyEmail' || mode === 'recoverEmail') {
          await verifyFirebaseActionCode(oobCode);
          await applyFirebaseActionCode(oobCode);
          if (cancelled) return;
          setStatus('success');
          setMessage(
            mode === 'verifyEmail'
              ? 'Correo verificado correctamente. Tu invitación quedará marcada como verificada en ContabFlow.'
              : 'El correo de acceso fue recuperado correctamente.'
          );
          return;
        }

        if (mode === 'resetPassword') {
          const resetEmail = await verifyResetPasswordCode(oobCode);
          if (cancelled) return;
          setEmail(resetEmail);
          setStatus('ready');
          setMessage('Ingresa tu nueva contraseña para completar el acceso.');
          return;
        }

        setStatus('error');
        setMessage('Tipo de acción no soportada.');
      } catch (error: any) {
        if (cancelled) return;
        setStatus('error');
        setMessage(error.message || 'El enlace venció o ya fue usado.');
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [mode, oobCode]);

  const handleResetPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (password.length < 8) {
      setStatus('ready');
      setMessage('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setStatus('ready');
      setMessage('Las contraseñas no coinciden.');
      return;
    }

    setSubmitting(true);
    try {
      await confirmResetPassword(oobCode, password);
      setStatus('success');
      setMessage('Contraseña actualizada. Ya puedes iniciar sesión en ContabFlow.');
    } catch (error: any) {
      setStatus('error');
      setMessage(error.message || 'No se pudo actualizar la contraseña.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="overflow-hidden border border-slate-200/80 bg-white/95 shadow-[0_24px_70px_rgba(15,23,42,0.14)]">
      <CardHeader className="space-y-5 border-b border-slate-100 px-6 pb-7 pt-7 sm:px-8">
        <Logo className="w-full max-w-[230px]" width={230} height={88} priority />
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Firebase Auth</p>
          <CardTitle className="text-3xl font-semibold tracking-tight text-slate-950">{modeLabel}</CardTitle>
          <CardDescription className="text-base leading-7 text-slate-600">
            ContabFlow valida este enlace con Firebase para cerrar el flujo de invitaciones, correos y claves.
          </CardDescription>
        </div>
      </CardHeader>

      <CardContent className="space-y-6 px-6 py-7 sm:px-8">
        {status === 'loading' && (
          <div className="flex items-center gap-3 rounded-md border bg-slate-50 px-4 py-3 text-slate-700">
            <Loader2 className="h-5 w-5 animate-spin" />
            Validando enlace...
          </div>
        )}

        {status === 'success' && (
          <div className="flex items-start gap-3 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-700">
            <CheckCircle2 className="mt-0.5 h-5 w-5" />
            <span className="text-sm leading-6">{message}</span>
          </div>
        )}

        {status === 'error' && (
          <div className="flex items-start gap-3 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-red-700">
            <AlertCircle className="mt-0.5 h-5 w-5" />
            <span className="text-sm leading-6">{message}</span>
          </div>
        )}

        {status === 'ready' && mode === 'resetPassword' && (
          <form onSubmit={handleResetPassword} className="space-y-5">
            <div className="rounded-md border bg-blue-50 px-4 py-3 text-sm text-blue-800">
              <MailCheck className="mr-2 inline h-4 w-4" />
              Cuenta: {email}
            </div>
            <div className="space-y-2">
              <Label>Nueva contraseña</Label>
              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="pl-10"
                  placeholder="Mínimo 8 caracteres"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Confirmar contraseña</Label>
              <Input
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
              />
            </div>
            {message && <p className="text-sm text-muted-foreground">{message}</p>}
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Guardar contraseña
            </Button>
          </form>
        )}

        <Button asChild variant="outline" className="w-full">
          <Link href="/login">Ir al inicio de sesión</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

export default function FirebaseActionPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Cargando...</div>}>
      <FirebaseActionContent />
    </Suspense>
  );
}
