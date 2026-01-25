'use client';

import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { loginSchema } from '@/lib/schemas';
import { useAuth } from '@/contexts/auth-context';
import { Logo } from '@/components/icons/logo';

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginForm() {
  const { login } = useAuth();
  const router = useRouter();
  const form = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const onSubmit = async (data: LoginFormValues) => {
    try {
      await login(data.email, data.password);
      router.replace('/dashboard');
    } catch (error) {
      // Error manejado en el contexto de autenticación
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
      <Card className="w-full max-w-md shadow-xl">
        {/* LOGO GRANDE Y CENTRADO - CAMBIO VISIBLE */}
        <div className="flex flex-col items-center justify-center pt-10 pb-4">
          <div className="mb-4 rounded-full bg-gradient-to-r from-green-50 to-blue-50 p-4">
            <Logo className="h-16 w-16 text-[#4CAF50]" />
          </div>
          <h1 className="text-4xl font-bold tracking-tight">
            <span className="text-[#4CAF50]">Contab</span>
            <span className="text-blue-600">Flow</span>
          </h1>
          <p className="mt-2 text-sm text-gray-500">SaaS Contable Automático</p>
        </div>

        <CardHeader className="text-center pb-2">
          <CardTitle className="text-2xl font-semibold">Iniciar Sesión</CardTitle>
          <CardDescription className="mt-2">
            Ingresa tus credenciales para acceder a tu cuenta
          </CardDescription>
        </CardHeader>

        <CardContent className="pt-4">
          <Form {...form}>
            <form
              onSubmit={form.handleSubmit(onSubmit)}
              className="space-y-6"
            >
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-sm font-medium">Correo Electrónico</FormLabel>
                    <FormControl>
                      <Input 
                        placeholder="nombre@ejemplo.com" 
                        className="h-11" 
                        {...field} 
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-sm font-medium">Contraseña</FormLabel>
                    <FormControl>
                      <Input 
                        type="password" 
                        placeholder="********" 
                        className="h-11"
                        {...field} 
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Button
                type="submit"
                className="w-full h-11 text-base bg-gradient-to-r from-[#4CAF50] to-blue-600 hover:from-[#3d8b40] hover:to-blue-700"
                disabled={form.formState.isSubmitting}
              >
                {form.formState.isSubmitting
                  ? 'Iniciando sesión...'
                  : 'Iniciar Sesión'}
              </Button>
            </form>
          </Form>
          
          <div className="mt-8 pt-6 border-t text-center">
            <p className="text-sm text-gray-600">
              ¿No tienes una cuenta?{' '}
              <Link 
                href="/signup" 
                className="font-semibold text-[#4CAF50] hover:underline"
              >
                Crear cuenta
              </Link>
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}