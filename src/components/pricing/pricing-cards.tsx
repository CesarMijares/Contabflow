'use client';

import { useState } from 'react';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Check, Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { useRouter } from 'next/navigation';
import { useToast } from '@/hooks/use-toast';

const PLANS = [
  {
    id: 'trial',
    name: 'Trial',
    price: 'Gratis',
    description: '14 días de prueba',
    features: [
      '14 días de prueba',
      'Funciones básicas',
      '1 empresa',
      'Hasta 50 asientos',
    ],
    buttonText: 'Plan Actual',
    highlighted: false,
  },
  {
    id: 'basic',
    name: 'Básico',
    price: '$19.99',
    period: '/mes',
    description: 'Para pequeñas empresas',
    features: [
      'Funciones básicas completas',
      'Hasta 3 empresas',
      'Asientos ilimitados',
      'Soporte por email',
    ],
    buttonText: 'Comenzar',
    highlighted: false,
  },
  {
    id: 'pro',
    name: 'Profesional',
    price: '$49.99',
    period: '/mes',
    description: 'Para empresas en crecimiento',
    features: [
      'Todas las funciones',
      'Empresas ilimitadas',
      'Asientos ilimitados',
      'Soporte prioritario',
      'Reportes avanzados',
      'Multi-usuario',
    ],
    buttonText: 'Comenzar',
    highlighted: true,
  },
];

export function PricingCards() {
  const { user, userProfile } = useAuth();
  const router = useRouter();
  const { toast } = useToast();
  const [loading, setLoading] = useState<string | null>(null);

  const handleSelectPlan = async (planId: string) => {
    if (!user) {
      router.push('/login');
      return;
    }

    if (planId === 'trial') {
      toast({
        title: 'Plan Trial',
        description: 'Ya estás en el plan Trial',
      });
      return;
    }

    setLoading(planId);

    try {
      const token = await user.getIdToken();

      const response = await fetch('/api/stripe/create-checkout-session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ plan: planId }),
      });

      if (!response.ok) {
        throw new Error('Error al crear sesión de pago');
      }

      const { url } = await response.json();
      
      // Redirigir a Stripe Checkout
      window.location.href = url;

    } catch (error: any) {
      console.error('Error:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo procesar el pago',
      });
      setLoading(null);
    }
  };

  const currentPlan = userProfile?.plan || 'trial';

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-6xl mx-auto">
      {PLANS.map((plan) => (
        <Card
          key={plan.id}
          className={`relative ${
            plan.highlighted
              ? 'border-blue-500 shadow-xl scale-105'
              : 'border-gray-200'
          }`}
        >
          {plan.highlighted && (
            <div className="absolute top-0 left-1/2 transform -translate-x-1/2 -translate-y-1/2">
              <span className="bg-blue-500 text-white text-xs font-bold px-3 py-1 rounded-full">
                POPULAR
              </span>
            </div>
          )}

          <CardHeader>
            <CardTitle className="text-2xl">{plan.name}</CardTitle>
            <CardDescription>{plan.description}</CardDescription>
            <div className="mt-4">
              <span className="text-4xl font-bold">{plan.price}</span>
              {plan.period && (
                <span className="text-gray-500 ml-1">{plan.period}</span>
              )}
            </div>
          </CardHeader>

          <CardContent>
            <ul className="space-y-3">
              {plan.features.map((feature, index) => (
                <li key={index} className="flex items-center gap-2">
                  <Check className="h-5 w-5 text-green-500 flex-shrink-0" />
                  <span className="text-sm">{feature}</span>
                </li>
              ))}
            </ul>
          </CardContent>

          <CardFooter>
            <Button
              className="w-full"
              variant={plan.highlighted ? 'default' : 'outline'}
              onClick={() => handleSelectPlan(plan.id)}
              disabled={loading === plan.id || currentPlan === plan.id}
            >
              {loading === plan.id ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Procesando...
                </>
              ) : currentPlan === plan.id ? (
                'Plan Actual'
              ) : (
                plan.buttonText
              )}
            </Button>
          </CardFooter>
        </Card>
      ))}
    </div>
  );
}
