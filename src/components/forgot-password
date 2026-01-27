// src/components/auth/forgot-password.tsx
'use client';

import { useState } from 'react';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AlertCircle, Mail, ArrowLeft } from 'lucide-react';
import { sendPasswordResetEmail } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSuccess(false);

    try {
      // Validación básica
      if (!email) {
        throw new Error('Por favor, ingresa tu correo electrónico');
      }

      if (!email.includes('@')) {
        throw new Error('Por favor, ingresa un correo válido');
      }

      // Enviar correo de recuperación con Firebase
      await sendPasswordResetEmail(auth, email);
      
      console.log('✅ Correo de recuperación enviado a:', email);
      
      // Mostrar mensaje de éxito
      setSuccess(true);
      
    } catch (error: any) {
      console.error('❌ Error al enviar correo de recuperación:', error);
      
      // Manejo de errores de Firebase
      if (error.code === 'auth/invalid-email') {
        setError('El correo electrónico no es válido.');
      } else if (error.code === 'auth/user-not-found') {
        setError('No existe una cuenta con este correo.');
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

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-gray-50 to-blue-50 p-4">
      <Card className="w-full max-w-md shadow-2xl border-0">
        <CardHeader className="text-center pt-8 pb-4">
          {/* Logo de ContabFlow - Identico al login */}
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

          <CardTitle className="text-2xl font-bold text-gray-800">
            {success ? 'Correo enviado' : 'Recuperar Contraseña'}
          </CardTitle>
          <CardDescription className="text-gray-600 text-base mt-2">
            {success 
              ? 'Revisa tu bandeja de entrada para restablecer tu contraseña.' 
              : 'Ingresa tu correo electrónico y te enviaremos un enlace para restablecer tu contraseña.'}
          </CardDescription>
        </CardHeader>
        
        <CardContent className="space-y-6">
          {/* Mensaje de error */}
          {error && (
            <div className="flex items-center gap-3 bg-red-50 border border-red-200 text-red-700 p-4 rounded-xl">
              <AlertCircle className="w-5 h-5 flex-shrink-0" />
              <span className="text-sm font-medium">{error}</span>
            </div>
          )}

          {/* Mensaje de éxito */}
          {success && (
            <div className="flex items-center gap-3 bg-green-50 border border-green-200 text-green-700 p-4 rounded-xl">
              <div className="w-5 h-5 flex-shrink-0 flex items-center justify-center">
                <span className="text-lg">✓</span>
              </div>
              <span className="text-sm font-medium">
                ¡Correo enviado exitosamente! Revisa tu bandeja de entrada y sigue las instrucciones para restablecer tu contraseña.
              </span>
            </div>
          )}

          {!success && (
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Campo Email */}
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
                    placeholder="nombre@ejemplo.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    disabled={loading}
                    className="pl-10 h-12 border-gray-300 focus:border-blue-500 focus:ring-blue-500 rounded-xl"
                  />
                </div>
              </div>

              {/* Botón de Enviar */}
              <Button 
                type="submit" 
                className="w-full h-12 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white font-semibold text-base rounded-xl shadow-lg hover:shadow-xl transition-all duration-200"
                disabled={loading}
              >
                {loading ? (
                  <div className="flex items-center justify-center">
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin mr-2"></div>
                    Enviando correo...
                  </div>
                ) : (
                  'Enviar enlace de recuperación'
                )}
              </Button>
            </form>
          )}

          {/* Botón de Volver al Login */}
          <div className="pt-4 border-t border-gray-100">
            <Link href="/login">
              <Button 
                variant="outline" 
                className="w-full h-12 border-2 border-gray-300 hover:border-gray-400 hover:bg-gray-50 text-gray-700 font-medium rounded-xl"
                disabled={loading}
              >
                <ArrowLeft className="w-5 h-5 mr-2" />
                Volver al inicio de sesión
              </Button>
            </Link>
          </div>

          {/* Enlace de Registro */}
          <div className="text-center">
            <p className="text-gray-600">
              ¿No tienes una cuenta?{' '}
              <Link 
                href="/signup" 
                className="font-semibold text-blue-600 hover:text-blue-800 transition-colors"
              >
                Regístrate
              </Link>
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}