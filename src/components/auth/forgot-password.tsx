'use client';

import { useState } from 'react';
import Link from 'next/link';
import { sendResetPasswordEmail } from '@/lib/firebase-auth-client';
import { Aviso, BOTON, BOTON_BORDE, CAMPO, ENLACE, ETIQUETA_CAMPO, Encabezado, Girando } from '@/components/auth/auth-ui';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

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
      if (!email.trim()) {
        throw new Error('Escribe tu correo.');
      }

      if (!/^\S+@\S+$/.test(email.trim())) {
        throw new Error('Ese correo está incompleto.');
      }

      await sendResetPasswordEmail(email.trim());
      setSuccess(true);
    } catch (error: any) {
      if (error.code === 'auth/invalid-email') {
        setError('El correo electrónico no es válido.');
      } else if (error.code === 'auth/user-not-found') {
        // H-13: la misma respuesta exista o no la cuenta (no revelar qué correos son clientes).
        setSuccess(true);
      } else if (error.code === 'auth/too-many-requests') {
        setError('Demasiados intentos. Intenta más tarde.');
      } else if (error.code === 'auth/network-request-failed') {
        setError('Error de conexión. Verifica tu internet.');
      } else {
        setError(error.message || 'Error al enviar el correo de recuperación.');
      }
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="flex w-full flex-col gap-4">
        <Encabezado titulo="Revisa tu correo">
          Si <strong className="break-words text-[#0A1B33]">{email.trim()}</strong> tiene una cuenta, le enviamos un enlace para crear una contraseña nueva.
        </Encabezado>
        <Aviso tono="info">El correo puede tardar unos minutos. Mira también en spam o promociones.</Aviso>
        <Link href="/login" className={BOTON}>
          Volver a entrar
        </Link>
        <button type="button" onClick={() => setSuccess(false)} className={BOTON_BORDE}>
          Usar otro correo
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex w-full flex-col gap-4">
      <Encabezado titulo="Recupera tu contraseña">Escribe tu correo y te enviamos un enlace para crear una nueva.</Encabezado>
      {error && <Aviso tono="error">{error}</Aviso>}
      <div className="flex flex-col gap-2">
        <Label htmlFor="email" className={ETIQUETA_CAMPO}>
          Correo
        </Label>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          placeholder="tu@empresa.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={loading}
          className={CAMPO}
        />
      </div>
      <button type="submit" className={BOTON} disabled={loading}>
        {loading ? (
          <>
            <Girando />
            Enviando…
          </>
        ) : (
          'Enviar enlace'
        )}
      </button>
      <p className="flex flex-wrap gap-x-6 gap-y-2 text-[15px]">
        <Link href="/login" className={ENLACE}>
          Volver a entrar
        </Link>
        <Link href="/signup" className={ENLACE}>
          Crear una cuenta
        </Link>
      </p>
    </form>
  );
}
