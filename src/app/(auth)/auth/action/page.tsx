'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  applyFirebaseActionCode,
  verifyFirebaseActionCode,
  verifyResetPasswordCode,
} from '@/lib/firebase-auth-client';
import { Aviso, BOTON, CAMPO, ENLACE, ETIQUETA_CAMPO, Encabezado, Girando } from '@/components/auth/auth-ui';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const MENSAJES: Record<string, string> = {
  'auth/expired-action-code': 'El enlace venció. Pide uno nuevo.',
  'auth/invalid-action-code': 'El enlace ya se usó o está incompleto.',
  'auth/user-disabled': 'Esta cuenta está deshabilitada.',
  'auth/network-request-failed': 'No hay conexión. Revisa tu internet y abre el enlace otra vez.',
};

function FirebaseActionContent() {
  const searchParams = useSearchParams();
  const mode = searchParams.get('mode') || '';
  const oobCode = searchParams.get('oobCode') || '';
  const [status, setStatus] = useState<'loading' | 'confirm' | 'ready' | 'success' | 'error'>('loading');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [problema, setProblema] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const modeLabel = useMemo(() => {
    if (mode === 'verifyEmail') return 'Confirma tu correo';
    if (mode === 'resetPassword') return 'Crea una contraseña nueva';
    if (mode === 'recoverEmail') return 'Recupera tu correo';
    return 'Enlace de ContabFlow';
  }, [mode]);

  useEffect(() => {
    let cancelled = false;

    async function run() {
      if (!oobCode) {
        setStatus('error');
        setMessage('El enlace está incompleto. Ábrelo otra vez desde el correo.');
        return;
      }

      try {
        if (mode === 'verifyEmail' || mode === 'recoverEmail') {
          // M-08: abrir el enlace no lo aplica. Los escáneres de correo abren
          // enlaces solos y quemaban el código; se confirma con un clic.
          const info: any = await verifyFirebaseActionCode(oobCode);
          if (cancelled) return;
          setEmail(String(info?.data?.email || ''));
          setStatus('confirm');
          return;
        }

        if (mode === 'resetPassword') {
          const resetEmail = await verifyResetPasswordCode(oobCode);
          if (cancelled) return;
          setEmail(resetEmail);
          setStatus('ready');
          return;
        }

        setStatus('error');
        setMessage('Este enlace no sirve para ContabFlow.');
      } catch (error: any) {
        if (cancelled) return;
        setStatus('error');
        setMessage(MENSAJES[error?.code] ?? 'El enlace venció o ya se usó.');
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
      setProblema('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setProblema('Las contraseñas no coinciden.');
      return;
    }

    setProblema('');
    setSubmitting(true);
    try {
      // M-01: el servidor aplica el código, cierra las sesiones abiertas en
      // otros dispositivos y avisa por correo.
      const respuesta = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ oobCode, newPassword: password }),
      });
      const resultado = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        const error: any = new Error(resultado?.error || 'No se pudo guardar la contraseña.');
        error.code = resultado?.code;
        throw error;
      }
      setStatus('success');
      setMessage('Tu contraseña nueva quedó guardada y cerramos tus sesiones en otros dispositivos. Ya puedes entrar.');
    } catch (error: any) {
      if (error?.code === 'auth/weak-password') {
        setProblema('Esa contraseña es muy fácil de adivinar. Prueba con otra.');
        return;
      }
      setStatus('error');
      setMessage(MENSAJES[error?.code] ?? 'No se pudo guardar la contraseña. Pide otro enlace e inténtalo de nuevo.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex w-full flex-col gap-4">
      <Encabezado titulo={modeLabel} />
      {status === 'loading' && (
        <p role="status" className="flex items-center gap-3 text-[#526077]">
          <Girando />
          Revisando el enlace…
        </p>
      )}
      {status === 'success' && <Aviso tono="ok">{message}</Aviso>}
      {status === 'error' && <Aviso tono="error">{message}</Aviso>}

      {status === 'confirm' && (
        <div className="flex flex-col gap-4">
          <p className="text-[#526077]">
            {mode === 'verifyEmail' ? 'Confirma que este correo es tuyo' : 'Confirma la recuperación de tu correo de acceso'}
            {email ? (
              <>
                {': '}
                <strong className="break-words text-[#0A1B33]">{email}</strong>
              </>
            ) : (
              '.'
            )}
          </p>
          <button
            type="button"
            className={BOTON}
            disabled={submitting}
            onClick={async () => {
              setSubmitting(true);
              try {
                await applyFirebaseActionCode(oobCode);
                setStatus('success');
                setMessage(
                  mode === 'verifyEmail'
                    ? 'Tu correo quedó confirmado. Ya puedes entrar.'
                    : 'El correo de acceso fue recuperado correctamente.'
                );
              } catch (error: any) {
                setStatus('error');
                setMessage(MENSAJES[error?.code] ?? 'El enlace venció o ya se usó.');
              } finally {
                setSubmitting(false);
              }
            }}
          >
            {submitting && <Girando />}
            {mode === 'verifyEmail' ? 'Confirmar mi correo' : 'Confirmar recuperación'}
          </button>
        </div>
      )}

      {status === 'ready' && mode === 'resetPassword' && (
        <form onSubmit={handleResetPassword} noValidate className="flex flex-col gap-4">
          <p className="text-[#526077]">
            Cuenta: <strong className="break-words text-[#0A1B33]">{email}</strong>
          </p>
          {problema && <Aviso tono="error">{problema}</Aviso>}
          <div className="flex flex-col gap-2">
            <Label htmlFor="nueva" className={ETIQUETA_CAMPO}>
              Contraseña nueva
            </Label>
            <Input id="nueva" type="password" autoComplete="new-password" aria-describedby="nueva-ayuda" value={password} onChange={(event) => setPassword(event.target.value)} className={CAMPO} />
            <p id="nueva-ayuda" className="text-sm text-[#526077]">Mínimo 8 caracteres.</p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="repetir" className={ETIQUETA_CAMPO}>
              Repítela
            </Label>
            <Input id="repetir" type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className={CAMPO} />
          </div>
          <button type="submit" className={BOTON} disabled={submitting}>
            {submitting && <Girando />}Guardar contraseña
          </button>
        </form>
      )}

      {status !== 'loading' && (
        <Link href={status === 'error' && mode === 'resetPassword' ? '/forgot-password' : '/login'} className={status === 'ready' || status === 'confirm' ? `${ENLACE} w-fit` : BOTON}>
          {status === 'error' && mode === 'resetPassword' ? 'Pedir otro enlace' : status === 'ready' || status === 'confirm' ? 'Volver a entrar' : 'Entrar a ContabFlow'}
        </Link>
      )}
    </div>
  );
}

export default function FirebaseActionPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Cargando...</div>}>
      <FirebaseActionContent />
    </Suspense>
  );
}
