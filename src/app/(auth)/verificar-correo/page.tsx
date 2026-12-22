'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { sendEmailVerification } from 'firebase/auth';
import { useAuth } from '@/contexts/auth-context';
import { Aviso, BOTON, BOTON_BORDE, ENLACE, Encabezado, Girando } from '@/components/auth/auth-ui';

/** Pantalla de espera hasta que el usuario confirme su correo con el enlace de Firebase. */
export default function VerificarCorreoPage() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState<'check' | 'resend' | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const check = async () => {
    if (!user) return router.replace('/login');
    setBusy('check');
    setMessage(null);
    try {
      await user.reload();
      if (user.emailVerified) {
        await user.getIdToken(true); // token nuevo con email_verified = true
        router.replace('/dashboard');
        return;
      }
      setMessage('Todavía no vemos la confirmación. Abre el enlace del correo y vuelve a intentar.');
    } finally {
      setBusy(null);
    }
  };

  const resend = async () => {
    if (!user) return router.replace('/login');
    setBusy('resend');
    setMessage(null);
    try {
      await sendEmailVerification(user);
      setMessage(`Enviamos un nuevo enlace a ${user.email}. Revisa también spam o promociones.`);
    } catch (error: any) {
      setMessage(
        error?.code === 'auth/too-many-requests'
          ? 'Ya enviamos varios enlaces. Espera unos minutos antes de pedir otro.'
          : 'No se pudo enviar el enlace. Intenta de nuevo.'
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex w-full flex-col gap-4">
      <Encabezado titulo="Confirma tu correo">
        Enviamos un enlace a <strong className="break-words text-[#0A1B33]">{user?.email ?? 'tu correo'}</strong>. Ábrelo y después pulsa «Ya lo confirmé».
      </Encabezado>
      {message && <Aviso tono="info">{message}</Aviso>}
      <button type="button" className={BOTON} onClick={check} disabled={busy !== null}>
        {busy === 'check' && <Girando />}Ya lo confirmé
      </button>
      <button type="button" className={BOTON_BORDE} onClick={resend} disabled={busy !== null}>
        {busy === 'resend' && <Girando />}Reenviar enlace
      </button>
      <button type="button" className={`${ENLACE} min-h-11 w-fit`} onClick={() => logout()}>
        Cerrar sesión
      </button>
    </div>
  );
}
