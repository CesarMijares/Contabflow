'use client';

import { useState } from 'react';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Check, Loader2, Sparkles, Zap, Crown } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { useRouter } from 'next/navigation';
import { useToast } from '@/hooks/use-toast';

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
    buttonText: 'Plan Actual',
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
    buttonText: 'Comenzar Ahora',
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
      'Multi-usuario y roles',
      'Integraciones avanzadas',
      'API de acceso completo',
    ],
    buttonText: 'Comenzar Ahora',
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
        description: 'Debes iniciar sesión para seleccionar un plan',
      });
      router.push('/login');
      return;
    }

    if (planId === 'trial') {
      toast({
        title: 'Plan Trial',
        description: 'Ya tienes acceso al plan Trial de 14 días',
      });
      return;
    }

    // Si ya tiene este plan
    const currentPlan = userProfile?.plan || 'trial';
    if (currentPlan === planId) {
      toast({
        title: 'Plan Actual',
        description: 'Este ya es tu plan activo',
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
        const error = await response.json();
        throw new Error(error.error || 'Error al crear sesión de pago');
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
    <div className="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-7xl mx-auto px-4">
      {PLANS.map((plan) => {
        const Icon = plan.icon;
        const isCurrentPlan = currentPlan === plan.id;
        
        return (
          <Card
            key={plan.id}
            className={`relative overflow-hidden transition-all duration-300 hover:shadow-2xl ${
              plan.highlighted
                ? 'border-2 border-purple-500 shadow-2xl scale-105 md:scale-110'
                : 'border border-gray-200 hover:border-blue-300'
            }`}
          >
            {/* Badge de plan popular */}
            {plan.highlighted && (
              <div className="absolute top-0 right-0 m-4">
                <Badge className="bg-gradient-to-r from-purple-500 to-pink-500 text-white border-0">
                  MÁS POPULAR
                </Badge>
              </div>
            )}

            {/* Fondo degradado superior */}
            <div className={`h-2 bg-gradient-to-r ${plan.color}`} />

            <CardHeader className="pb-4">
              <div className="flex items-center gap-3 mb-2">
                <div className={`p-2 rounded-lg bg-gradient-to-r ${plan.color}`}>
                  <Icon className="h-6 w-6 text-white" />
                </div>
                <CardTitle className="text-2xl">{plan.name}</CardTitle>
              </div>
              
              <CardDescription className="text-base">
                {plan.description}
              </CardDescription>
              
              <div className="mt-6">
                <div className="flex items-baseline gap-1">
                  <span className="text-5xl font-bold bg-gradient-to-r from-gray-900 to-gray-600 bg-clip-text text-transparent">
                    {plan.price}
                  </span>
                  {plan.period && (
                    <span className="text-gray-500 text-lg font-medium">
                      {plan.period}
                    </span>
                  )}
                </div>
                {isCurrentPlan && (
                  <Badge variant="outline" className="mt-3 border-green-500 text-green-600">
                    Plan Actual
                  </Badge>
                )}
              </div>
            </CardHeader>

            <CardContent className="pb-6">
              <ul className="space-y-3">
                {plan.features.map((feature, index) => (
                  <li key={index} className="flex items-start gap-3">
                    <div className="mt-0.5">
                      <div className={`p-1 rounded-full bg-gradient-to-r ${plan.color}`}>
                        <Check className="h-3 w-3 text-white" />
                      </div>
                    </div>
                    <span className="text-sm text-gray-700 leading-relaxed">
                      {feature}
                    </span>
                  </li>
                ))}
              </ul>
            </CardContent>

            <CardFooter className="pt-0">
              <Button
                className={`w-full h-12 text-base font-semibold transition-all ${
                  plan.highlighted
                    ? 'bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white shadow-lg'
                    : isCurrentPlan
                    ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                    : 'bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white'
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
                  'Plan Actual'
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