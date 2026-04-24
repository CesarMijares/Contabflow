'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Crown, Loader2, Sparkles, Zap } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';

const PLANS = [
  {
    id: 'trial',
    name: 'Trial',
    price: 'Gratis',
    icon: Sparkles,
    description: '14 días de prueba',
    features: [
      '14 días de prueba gratis',
      'Funciones básicas',
      '1 empresa',
      'Hasta 50 asientos contables',
      'Soporte por email',
    ],
    buttonText: 'Plan actual',
    highlighted: false,
    color: 'from-gray-400 to-gray-600',
  },
  {
    id: 'basic',
    name: 'Básico',
    price: '$19.99',
    icon: Zap,
    period: '/mes',
    description: 'Perfecto para pequeñas empresas',
    features: [
      'Todas las funciones básicas',
      'Hasta 3 empresas',
      'Asientos contables ilimitados',
      'Reportes estándar',
      'Soporte por email',
      'Actualizaciones automáticas',
    ],
    buttonText: 'Comenzar ahora',
    highlighted: false,
    color: 'from-blue-400 to-blue-600',
  },
  {
    id: 'pro',
    name: 'Profesional',
    price: '$49.99',
    icon: Crown,
    period: '/mes',
    description: 'Para empresas en crecimiento',
    features: [
      'Todas las funciones premium',
      'Empresas ilimitadas',
      'Asientos contables ilimitados',
      'Reportes avanzados y personalizados',
      'Soporte prioritario 24/7',
      'Multiusuario y roles',
      'Integraciones avanzadas',
      'API de acceso completo',
    ],
    buttonText: 'Comenzar ahora',
    highlighted: true,
    color: 'from-purple-400 to-purple-600',
  },
];

export function PricingCards() {
  const { user, userProfile } = useAuth();
  const router = useRouter();
  const { toast } = useToast();
  const [loading, setLoading] = useState<string | null>(null);

  const handleSelectPlan = async (planId: string) => {
    if (!user) {
      toast({
        title: 'Inicia sesión',
        description: 'Debes iniciar sesión para seleccionar un plan.',
      });
      router.push('/login');
      return;
    }

    if (planId === 'trial') {
      toast({
        title: 'Plan Trial',
        description: 'Ya tienes acceso al plan Trial de 14 días.',
      });
      return;
    }

    const currentPlan = userProfile?.plan || 'trial';
    if (currentPlan === planId) {
      toast({
        title: 'Plan actual',
        description: 'Ese ya es tu plan activo.',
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
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ plan: planId }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Error al crear la sesión de pago.');
      }

      const { url } = await response.json();
      window.location.href = url;
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo procesar el pago.',
      });
      setLoading(null);
    }
  };

  const currentPlan = userProfile?.plan || 'trial';

  return (
    <div className="mx-auto grid max-w-7xl grid-cols-1 gap-8 px-4 md:grid-cols-3">
      {PLANS.map((plan) => {
        const Icon = plan.icon;
        const isCurrentPlan = currentPlan === plan.id;

        return (
          <Card
            key={plan.id}
            className={`relative overflow-hidden transition-all duration-300 hover:shadow-2xl ${
              plan.highlighted
                ? 'scale-105 border-2 border-purple-500 shadow-2xl md:scale-110'
                : 'border border-gray-200 hover:border-blue-300'
            }`}
          >
            {plan.highlighted && (
              <div className="absolute right-0 top-0 m-4">
                <Badge className="border-0 bg-gradient-to-r from-purple-500 to-pink-500 text-white">
                  MÁS POPULAR
                </Badge>
              </div>
            )}

            <div className={`h-2 bg-gradient-to-r ${plan.color}`} />

            <CardHeader className="pb-4">
              <div className="mb-2 flex items-center gap-3">
                <div className={`rounded-lg bg-gradient-to-r p-2 ${plan.color}`}>
                  <Icon className="h-6 w-6 text-white" />
                </div>
                <CardTitle className="text-2xl">{plan.name}</CardTitle>
              </div>

              <CardDescription className="text-base">{plan.description}</CardDescription>

              <div className="mt-6">
                <div className="flex items-baseline gap-1">
                  <span className="bg-gradient-to-r from-gray-900 to-gray-600 bg-clip-text text-5xl font-bold text-transparent">
                    {plan.price}
                  </span>
                  {plan.period ? (
                    <span className="text-lg font-medium text-gray-500">{plan.period}</span>
                  ) : null}
                </div>
                {isCurrentPlan ? (
                  <Badge variant="outline" className="mt-3 border-green-500 text-green-600">
                    Plan actual
                  </Badge>
                ) : null}
              </div>
            </CardHeader>

            <CardContent className="pb-6">
              <ul className="space-y-3">
                {plan.features.map((feature, index) => (
                  <li key={index} className="flex items-start gap-3">
                    <div className="mt-0.5">
                      <div className={`rounded-full bg-gradient-to-r p-1 ${plan.color}`}>
                        <Check className="h-3 w-3 text-white" />
                      </div>
                    </div>
                    <span className="text-sm leading-relaxed text-gray-700">{feature}</span>
                  </li>
                ))}
              </ul>
            </CardContent>

            <CardFooter className="pt-0">
              <Button
                className={`h-12 w-full text-base font-semibold transition-all ${
                  plan.highlighted
                    ? 'bg-gradient-to-r from-purple-600 to-pink-600 text-white shadow-lg hover:from-purple-700 hover:to-pink-700'
                    : isCurrentPlan
                      ? 'cursor-not-allowed bg-gray-100 text-gray-400'
                      : 'bg-gradient-to-r from-blue-600 to-blue-700 text-white hover:from-blue-700 hover:to-blue-800'
                }`}
                onClick={() => handleSelectPlan(plan.id)}
                disabled={loading === plan.id || isCurrentPlan}
              >
                {loading === plan.id ? (
                  <>
                    <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                    Procesando...
                  </>
                ) : isCurrentPlan ? (
                  'Plan actual'
                ) : (
                  plan.buttonText
                )}
              </Button>
            </CardFooter>
          </Card>
        );
      })}
    </div>
  );
}
