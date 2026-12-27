'use client';

import { useAuth } from '@/contexts/auth-context';
import { useState } from 'react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff } from 'lucide-react';
import { Aviso, BOTON, CAMPO, ENLACE, ETIQUETA_CAMPO, Encabezado, Girando } from '@/components/auth/auth-ui';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { signupSchema } from '@/lib/schemas';

type SignupFormValues = z.infer<typeof signupSchema>;

export default function SignupForm() {
  const { signup } = useAuth();
  const searchParams = useSearchParams();
  const noRegistrado = searchParams.get('motivo') === 'no-registrado';
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [yaExiste, setYaExiste] = useState(false);
  const [loading, setLoading] = useState(false);
  const [aceptaLegal, setAceptaLegal] = useState(false);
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
    if (!aceptaLegal) {
      setError('Para crear tu cuenta debes aceptar los Términos y la Política de privacidad.');
      return;
    }
    try {
      setError('');
      setYaExiste(false);
      setLoading(true);

      await signup(data.name, data.email, data.password);
      router.replace('/verificar-correo');
    } catch (error: any) {
      if (error.code === 'auth/email-already-in-use') {
        setYaExiste(true);
        setError('Este correo ya tiene una cuenta.');
      } else if (error.code === 'auth/invalid-email') {
        setError('El correo electrónico no es válido.');
      } else if (error.code === 'auth/weak-password') {
        setError('La contraseña es demasiado débil. Debe tener al menos 8 caracteres.');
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
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex w-full flex-col gap-4">
      <Encabezado titulo="Crea tu cuenta">Empieza a facturar y llevar tu contabilidad en un solo lugar.</Encabezado>

      {noRegistrado && !error && (
        <Aviso tono="aviso">
          Ese correo de Google no está registrado en ContabFlow. Crea tu cuenta aquí con el mismo correo, o pide a tu empresa que te
          invite.
        </Aviso>
      )}
      {error && (
        <Aviso tono="error">
          {error}{' '}
          {yaExiste && (
            <Link href="/forgot-password" className="font-semibold underline">
              Recupera tu contraseña
            </Link>
          )}
        </Aviso>
      )}

      <div className="flex flex-col gap-2">
        <Label htmlFor="name" className={ETIQUETA_CAMPO}>
          Nombre
        </Label>
        <Input
          id="name"
          type="text"
          autoComplete="name"
          placeholder="Nombre y apellido"
          className={CAMPO}
          disabled={loading}
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? 'name-error' : undefined}
          {...register('name')}
        />
        {errors.name && <p id="name-error" className="text-sm text-red-700">{errors.name.message}</p>}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="email" className={ETIQUETA_CAMPO}>
          Correo
        </Label>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          placeholder="tu@empresa.com"
          className={CAMPO}
          disabled={loading}
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? 'email-error' : undefined}
          {...register('email')}
        />
        {errors.email && <p id="email-error" className="text-sm text-red-700">{errors.email.message}</p>}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="password" className={ETIQUETA_CAMPO}>
          Contraseña
        </Label>
        <div className="relative">
          <Input
            id="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            className={`${CAMPO} pr-14`}
            disabled={loading}
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? 'password-error' : 'password-ayuda'}
            {...register('password')}
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center text-slate-500 hover:text-slate-700"
            disabled={loading}
            aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          >
            {showPassword ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
          </button>
        </div>
        {errors.password ? (
          <p id="password-error" className="text-sm text-red-700">{errors.password.message}</p>
        ) : (
          <p id="password-ayuda" className="text-sm text-[#526077]">Mínimo 8 caracteres.</p>
        )}
      </div>

      <label htmlFor="acepta-legal" className="flex cursor-pointer items-start gap-3 text-sm text-[#334155]">
        <input
          id="acepta-legal"
          type="checkbox"
          checked={aceptaLegal}
          onChange={(event) => setAceptaLegal(event.target.checked)}
          disabled={loading}
          className="mt-0.5 h-5 w-5 shrink-0 accent-[#2563EB]"
        />
        <span>
          Acepto los{' '}
          <Link href="/terminos" target="_blank" className={ENLACE}>
            Términos de uso
          </Link>{' '}
          y la{' '}
          <Link href="/privacidad" target="_blank" className={ENLACE}>
            Política de privacidad
          </Link>{' '}
          de ContabFlow.
        </span>
      </label>

      <button type="submit" className={BOTON} disabled={loading || !aceptaLegal}>
        {loading ? (
          <>
            <Girando />
            Creando cuenta…
          </>
        ) : (
          'Crear cuenta'
        )}
      </button>

      <p className="text-sm text-[#526077]">
        Te enviaremos un enlace para confirmar tu correo. Después también podrás entrar con Google usando ese mismo correo.
      </p>
      <p className="text-[15px] text-[#526077]">
        ¿Ya tienes cuenta?{' '}
        <Link href="/login" className={ENLACE}>
          Entra aquí
        </Link>
      </p>
    </form>
  );
}
