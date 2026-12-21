'use client';

import { routeAfterLogin, useAuth } from '@/contexts/auth-context';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, Eye, EyeOff, Loader2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type Modo = 'empresa' | 'contador';

const TEXTOS: Record<Modo, { titulo: string; subtitulo: string }> = {
  empresa: { titulo: 'Entra a tu empresa', subtitulo: 'Factura, registra y revisa tus estados financieros.' },
  contador: { titulo: 'Entra a tus clientes', subtitulo: 'Cambia entre las empresas que llevas sin cerrar sesión.' },
};

export function LoginForm() {
  const { login, loginWithGoogle } = useAuth();
  const [modo, setModo] = useState<Modo>('empresa');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const router = useRouter();
  const next = useSearchParams().get('next');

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
      router.replace(routeAfterLogin(access, next));
    } catch (error: any) {
      if (error.code === 'EMAIL_NOT_VERIFIED') {
        setError(`${error.message} Te reenviamos el enlace; revisa también la carpeta de spam.`);
      } else if (error.code === 'auth/invalid-credential') {
        setError('Correo o contraseña incorrectos');
      } else if (error.code === 'auth/too-many-requests') {
        setError('Demasiados intentos. Intenta más tarde');
      } else if (error.code === 'auth/user-not-found' || error.code === 'auth/wrong-password') {
        // H-13: el mismo mensaje para correo inexistente y contraseña equivocada.
        setError('Correo o contraseña incorrectos');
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
      router.replace(routeAfterLogin(access, next));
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

  const pestana = (activa: boolean) =>
    `h-10 flex-1 rounded-lg text-sm font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0B57B8] ${
      activa ? 'bg-white text-slate-950 shadow-[0_1px_3px_rgba(15,27,45,0.15)]' : 'text-slate-600 hover:text-slate-900'
    }`;

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="flex min-w-0 flex-1 basis-[400px] flex-col gap-5 rounded-[18px] bg-white px-6 py-8 text-slate-950 shadow-[0_24px_60px_rgba(0,0,0,0.35)] sm:px-9"
    >
      <div role="tablist" aria-label="Tipo de cuenta" className="flex gap-1 rounded-[10px] bg-slate-100 p-1">
        <button type="button" role="tab" aria-selected={modo === 'empresa'} onClick={() => setModo('empresa')} className={pestana(modo === 'empresa')}>
          Mi empresa
        </button>
        <button type="button" role="tab" aria-selected={modo === 'contador'} onClick={() => setModo('contador')} className={pestana(modo === 'contador')}>
          Soy contador
        </button>
      </div>

      <div className="flex flex-col gap-1.5">
        <h1 className="text-[28px] font-bold tracking-tight">{TEXTOS[modo].titulo}</h1>
        <p className="text-[15px] leading-normal text-slate-600">{TEXTOS[modo].subtitulo}</p>
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-3 rounded-[10px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-red-800">
          <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0" aria-hidden="true" />
          <span className="text-sm leading-6">{error}</span>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <Label htmlFor="email" className="text-sm font-semibold text-slate-900">
          Correo
        </Label>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          placeholder="tu@empresa.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          disabled={loading}
          className="h-12 rounded-[10px] border-slate-300 bg-white px-3.5 text-[15px] text-slate-900 placeholder:text-slate-400 focus-visible:ring-[#0B57B8]"
        />
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-4">
          <Label htmlFor="password" className="text-sm font-semibold text-slate-900">
            Contraseña
          </Label>
          <Link href="/forgot-password" className="text-[13px] font-medium text-[#0B57B8] hover:text-[#08408A] hover:underline">
            ¿La olvidaste?
          </Link>
        </div>
        <div className="relative">
          <Input
            id="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            disabled={loading}
            className="h-12 rounded-[10px] border-slate-300 bg-white pl-3.5 pr-12 text-[15px] text-slate-900 placeholder:text-slate-400 focus-visible:ring-[#0B57B8]"
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            className="absolute right-0.5 top-0.5 flex h-11 w-11 items-center justify-center text-slate-500 hover:text-slate-700"
            disabled={loading}
            aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          >
            {showPassword ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
          </button>
        </div>
      </div>

      <button
        type="submit"
        disabled={loading}
        className="flex h-12 items-center justify-center rounded-[10px] bg-[#0B57B8] text-base font-semibold text-white transition hover:bg-[#08408A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B57B8] disabled:opacity-70"
      >
        {loading ? (
          <>
            <Loader2 className="mr-2 h-5 w-5 animate-spin" aria-hidden="true" />
            Entrando…
          </>
        ) : (
          'Entrar'
        )}
      </button>

      <div className="flex items-center gap-3 text-[13px] text-slate-500" aria-hidden="true">
        <span className="h-px flex-1 bg-slate-200" />o<span className="h-px flex-1 bg-slate-200" />
      </div>

      <button
        type="button"
        onClick={handleGoogleLogin}
        disabled={loading}
        className="flex h-12 items-center justify-center gap-2.5 rounded-[10px] border border-slate-300 bg-white text-[15px] font-semibold text-slate-900 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B57B8] disabled:opacity-70"
      >
        <svg className="h-[18px] w-[18px]" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
          <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
        </svg>
        Entrar con Google
      </button>

      <p className="text-center text-xs leading-normal text-slate-600">
        Dueños y administradores confirman el acceso con un código de su teléfono.
      </p>
      <p className="text-center text-[13px]">
        <Link href="/contacto" className="font-semibold text-[#0B57B8] hover:underline">
          ¿No puedes entrar? Contacta a soporte
        </Link>
      </p>
    </form>
  );
}
