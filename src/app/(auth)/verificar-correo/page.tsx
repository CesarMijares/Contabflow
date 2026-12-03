'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { sendEmailVerification } from 'firebase/auth';
import { Loader2, LogOut, MailCheck } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';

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
    <div className="flex h-full items-center justify-center p-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MailCheck className="h-5 w-5 text-blue-600" />
            Confirma tu correo
          </CardTitle>
          <CardDescription>
            Enviamos un enlace a <strong>{user?.email ?? 'tu correo'}</strong>. Ábrelo para confirmar que el correo es tuyo
            y después pulsa «Ya lo confirmé».
          </CardDescription>
        </CardHeader>
        <CardContent>{message && <p className="text-sm text-slate-700">{message}</p>}</CardContent>
        <CardFooter className="flex flex-col gap-2">
          <Button className="w-full" onClick={check} disabled={busy !== null}>
            {busy === 'check' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Ya lo confirmé
          </Button>
          <Button variant="outline" className="w-full" onClick={resend} disabled={busy !== null}>
            {busy === 'resend' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Reenviar enlace
          </Button>
          <Button variant="ghost" className="w-full" onClick={() => logout()}>
            <LogOut className="mr-2 h-4 w-4" />
            Cerrar sesión
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
