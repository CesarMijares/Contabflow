'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { useRouter } from 'next/navigation';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { signupSchema } from '@/lib/schemas';
import { auth, db } from '@/lib/firebase';
import { AlertCircle, Mail, Lock, User, ArrowLeft, Eye, EyeOff } from 'lucide-react';

type SignupFormValues = z.infer<typeof signupSchema>;

export default function SignupForm() {
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  
  const { register, handleSubmit, formState: { errors } } = useForm<SignupFormValues>({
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

      // Validaciones manuales adicionales
      if (!data.name || !data.email || !data.password) {
        throw new Error('Por favor, completa todos los campos');
      }

      if (!data.email.includes('@')) {
        throw new Error('Por favor, ingresa un correo válido');
      }

      if (data.password.length < 6) {
        throw new Error('La contraseña debe tener al menos 6 caracteres');
      }

      // Crear usuario en Firebase Authentication
      const userCredential = await createUserWithEmailAndPassword(auth, data.email, data.password);
      const user = userCredential.user;

      console.log('✅ Usuario creado en Authentication:', user.email);

      // CREAR PERFIL EN FIRESTORE
      try {
        await setDoc(doc(db, 'users', user.uid), {
          uid: user.uid,
          name: data.name,
          email: data.email,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          role: 'user',
          status: 'active',
          emailVerified: false,
          lastLoginAt: null,
          // Agrega más campos según necesites
        });
        
        console.log('✅ Perfil de usuario creado en Firestore');
        
        // Redirigir a la página de empresa
        router.replace('/dashboard');
        
      } catch (firestoreError: any) {
        console.error('❌ Error al crear perfil en Firestore:', firestoreError);
        
        // Si Firestore falla, el usuario ya está creado en Authentication
        // Podemos redirigir igualmente o mostrar un mensaje
        setError('Cuenta creada, pero hubo un error al guardar los datos adicionales. Intenta iniciar sesión.');
        
        // Esperar un momento antes de redirigir
        setTimeout(() => {
          router.replace('/login');
        }, 3000);
      }
      
    } catch (error: any) {
      console.error('❌ Error en registro:', error);
      
      // Manejo de errores de Firebase
      if (error.code === 'auth/email-already-in-use') {
        setError('Este correo ya está registrado. ¿Olvidaste tu contraseña?');
      } else if (error.code === 'auth/invalid-email') {
        setError('El correo electrónico no es válido.');
      } else if (error.code === 'auth/weak-password') {
        setError('La contraseña es demasiado débil. Debe tener al menos 6 caracteres.');
      } else if (error.code === 'auth/operation-not-allowed') {
        setError('El registro con email/contraseña no está habilitado.');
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
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-gray-50 to-blue-50 p-4">
      <Card className="w-full max-w-md shadow-2xl border-0">
        <CardHeader className="text-center pt-8 pb-4">
          {/* Logo de ContabFlow - Mismo diseño que login */}
          <div className="flex flex-col items-center mb-6">
            <div className="relative w-28 h-28 mb-3">
              <div className="relative w-full h-full rounded-2xl overflow-hidden border border-blue-200 shadow-md transition-all duration-300 hover:shadow-lg">
                <Image
                  src="/imagenes/contabflow_original.jpeg"
                  alt="Logo de ContabFlow"
                  fill
                  className="object-cover"
                  sizes="(max-width: 112px) 100vw, 112px"
                  priority
                />
              </div>
            </div>
          </div>

          <CardTitle className="text-2xl font-bold text-gray-800">Crear Cuenta</CardTitle>
          <CardDescription className="text-gray-600 text-base mt-2">
            Crea tu cuenta para empezar a automatizar tu contabilidad
          </CardDescription>
        </CardHeader>
        
        <CardContent className="space-y-6">
          {/* Botón para volver al login */}
          <div className="flex justify-start mb-2">
            <Link 
              href="/login" 
              className="inline-flex items-center text-sm text-blue-600 hover:text-blue-800 transition-colors"
            >
              <ArrowLeft className="w-4 h-4 mr-1" />
              Volver al inicio de sesión
            </Link>
          </div>

          {/* Mensaje de error */}
          {error && (
            <div className="flex items-center gap-3 bg-red-50 border border-red-200 text-red-700 p-4 rounded-xl">
              <AlertCircle className="w-5 h-5 flex-shrink-0" />
              <span className="text-sm font-medium">{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
            {/* Campo Nombre - Mismo estilo que login */}
            <div className="space-y-2.5">
              <Label htmlFor="name" className="text-sm font-medium text-gray-700">
                Nombre
              </Label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <User className="h-5 w-5 text-gray-400" />
                </div>
                <Input
                  id="name"
                  type="text"
                  placeholder="César Mijares"
                  className="pl-10 h-12 border-gray-300 focus:border-blue-500 focus:ring-blue-500 rounded-xl"
                  disabled={loading}
                  {...register('name')}
                />
              </div>
              {errors.name && (
                <p className="text-sm text-red-600 mt-1">{errors.name.message}</p>
              )}
            </div>

            {/* Campo Email - Mismo estilo que login */}
            <div className="space-y-2.5">
              <Label htmlFor="email" className="text-sm font-medium text-gray-700">
                Correo Electrónico
              </Label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Mail className="h-5 w-5 text-gray-400" />
                </div>
                <Input
                  id="email"
                  type="email"
                  placeholder="example@mail.com"
                  className="pl-10 h-12 border-gray-300 focus:border-blue-500 focus:ring-blue-500 rounded-xl"
                  disabled={loading}
                  {...register('email')}
                />
              </div>
              {errors.email && (
                <p className="text-sm text-red-600 mt-1">{errors.email.message}</p>
              )}
            </div>

            {/* Campo Contraseña - Mismo estilo que login */}
            <div className="space-y-2.5">
              <Label htmlFor="password" className="text-sm font-medium text-gray-700">
                Contraseña
              </Label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Lock className="h-5 w-5 text-gray-400" />
                </div>
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="********"
                  className="pl-10 pr-10 h-12 border-gray-300 focus:border-blue-500 focus:ring-blue-500 rounded-xl"
                  disabled={loading}
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center"
                  disabled={loading}
                >
                  {showPassword ? (
                    <EyeOff className="h-5 w-5 text-gray-400 hover:text-gray-600" />
                  ) : (
                    <Eye className="h-5 w-5 text-gray-400 hover:text-gray-600" />
                  )}
                </button>
              </div>
              {errors.password && (
                <p className="text-sm text-red-600 mt-1">{errors.password.message}</p>
              )}
              <p className="text-xs text-gray-500 mt-1">Mínimo 6 caracteres</p>
            </div>

            {/* Botón de Registro - Mismo estilo que login */}
            <Button 
              type="submit" 
              className="w-full h-12 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white font-semibold text-base rounded-xl shadow-lg hover:shadow-xl transition-all duration-200"
              disabled={loading}
            >
              {loading ? (
                <div className="flex items-center justify-center">
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin mr-2"></div>
                  Creando cuenta...
                </div>
              ) : (
                'Crear Cuenta'
              )}
            </Button>
          </form>

          {/* Separador - Mismo estilo que login */}
          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-gray-300"></div>
            </div>
            <div className="relative flex justify-center text-sm">
              <span className="px-3 bg-white text-gray-500 uppercase font-semibold tracking-wider">
                O regístrate con
              </span>
            </div>
          </div>

          {/* Botón Google - Mismo estilo que login */}
          <Button 
            variant="outline" 
            className="w-full h-12 border-2 border-gray-300 hover:border-gray-400 hover:bg-gray-50 text-gray-700 font-medium rounded-xl"
            disabled={loading}
            type="button"
            onClick={() => console.log('Google signup')}
          >
            <svg className="w-5 h-5 mr-3" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
            </svg>
            Google
          </Button>

          {/* Enlace de Login - Mismo estilo que login */}
          <div className="text-center pt-4 border-t border-gray-100">
            <p className="text-gray-600">
              ¿Ya tienes una cuenta?{' '}
              <Link 
                href="/login" 
                className="font-semibold text-blue-600 hover:text-blue-800 transition-colors"
              >
                Inicia Sesión
              </Link>
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
