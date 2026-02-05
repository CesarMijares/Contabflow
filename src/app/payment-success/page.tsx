'use client';

import { useEffect, useState, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { CheckCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

function PaymentSuccessContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const sessionId = searchParams.get('session_id');

  useEffect(() => {
    // Simular verificación
    const timer = setTimeout(() => {
      setLoading(false);
    }, 2000);

    return () => clearTimeout(timer);
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <Loader2 className="h-16 w-16 animate-spin text-blue-600 mx-auto mb-4" />
          <p className="text-gray-600">Verificando pago...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-gray-50 to-blue-50">
      <div className="text-center bg-white p-12 rounded-2xl shadow-2xl max-w-md">
        <CheckCircle className="h-24 w-24 text-green-500 mx-auto mb-6" />
        
        <h1 className="text-3xl font-bold text-gray-800 mb-4">
          ¡Pago Exitoso!
        </h1>
        
        <p className="text-gray-600 mb-8">
          Tu suscripción ha sido activada correctamente. Ya puedes disfrutar de todas las funciones de tu plan.
        </p>

        <div className="space-y-3">
          <Button
            onClick={() => router.push('/dashboard')}
            className="w-full"
          >
            Ir al Dashboard
          </Button>
          
          <Button
            onClick={() => router.push('/empresas')}
            variant="outline"
            className="w-full"
          >
            Gestionar Empresas
          </Button>
        </div>

        {sessionId && (
          <p className="mt-6 text-xs text-gray-400">
            ID de sesión: {sessionId.substring(0, 20)}...
          </p>
        )}
      </div>
    </div>
  );
}

export default function PaymentSuccessPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Loader2 className="h-16 w-16 animate-spin text-blue-600" />
      </div>
    }>
      <PaymentSuccessContent />
    </Suspense>
  );
}