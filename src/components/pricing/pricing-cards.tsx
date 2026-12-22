'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowUpRight,
  Check,
  CreditCard,
  Crown,
  Loader2,
  Shield,
  Sparkles,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from '@/components/ui/carousel';

type PlanId = 'trial' | 'basic' | 'pro' | 'enterprise';

const PLAN_ORDER: PlanId[] = ['trial', 'basic', 'pro', 'enterprise'];

const PLANS: Array<{
  id: PlanId;
  name: string;
  price: string;
  icon: LucideIcon;
  description: string;
  features: string[];
  buttonText: string;
  color: string;
}> = [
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
      'Hasta 2 usuarios',
      'Hasta 50 asientos contables',
      'Soporte por email',
    ],
    buttonText: 'Plan actual',
    color: 'from-gray-400 to-gray-600',
  },
  {
    id: 'basic',
    name: 'Básico',
    price: '$19.99',
    icon: Zap,
    description: 'Perfecto para pequeñas empresas',
    features: [
      'Todas las funciones básicas',
      'Hasta 3 empresas',
      'Hasta 2 usuarios por empresa',
      'Asientos contables ilimitados',
      'Reportes estándar',
      'Soporte por email',
      'Actualizaciones automáticas',
    ],
    buttonText: 'Actualizar ahora',
    color: 'from-blue-400 to-blue-600',
  },
  {
    id: 'pro',
    name: 'Profesional',
    price: '$49.99',
    icon: Crown,
    description: 'Para empresas en crecimiento',
    features: [
      'Módulos tributarios y producción',
      'Empresas ilimitadas',
      'Reportes avanzados',
      'Soporte prioritario 24/7',
      'Hasta 5 usuarios por empresa, con roles',
      'Integraciones avanzadas',
    ],
    buttonText: 'Subir al siguiente nivel',
    color: 'from-purple-400 to-purple-600',
  },
  {
    id: 'enterprise',
    name: 'Empresarial',
    price: '$99.99',
    icon: Shield,
    description: 'Máxima capacidad operativa',
    features: [
      'Todo lo incluido en Pro',
      'Hasta 15 usuarios por empresa',
      'Mayor capacidad operativa',
      'Escalamiento para equipos más grandes',
      'Soporte administrativo prioritario',
      'Preparado para crecimiento sostenido',
    ],
    buttonText: 'Ir al máximo nivel',
    color: 'from-emerald-400 to-emerald-600',
  },
];

function getPlanIndex(plan: string | null | undefined) {
  const normalized = String(plan || 'trial').toLowerCase() as PlanId;
  const index = PLAN_ORDER.indexOf(normalized);
  return index >= 0 ? index : 0;
}

function useVerticalPricingCarousel() {
  const [isVertical, setIsVertical] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 767px)');
    const sync = (matches: boolean) => setIsVertical(matches);

    sync(mediaQuery.matches);

    const listener = (event: MediaQueryListEvent) => sync(event.matches);
    mediaQuery.addEventListener('change', listener);

    return () => mediaQuery.removeEventListener('change', listener);
  }, []);

  return isVertical;
}

/** Con Datafast en producción, el botón principal paga con Datafast y permite renovar el plan actual. */
const DATAFAST_PRODUCCION = process.env.NEXT_PUBLIC_DATAFAST_ENV === 'production';

export function PricingCards() {
  const { user, userProfile } = useAuth();
  const router = useRouter();
  const { toast } = useToast();
  const [loading, setLoading] = useState<string | null>(null);
  const isVertical = useVerticalPricingCarousel();

  const currentPlan = (userProfile?.plan || 'trial').toLowerCase() as PlanId;
  const currentPlanIndex = getPlanIndex(currentPlan);

  const visiblePlans = useMemo(
    () => PLANS.filter((plan) => getPlanIndex(plan.id) >= currentPlanIndex),
    [currentPlanIndex]
  );

  const nextUpgradePlan = useMemo(
    () => PLANS.find((plan) => getPlanIndex(plan.id) === currentPlanIndex + 1) ?? null,
    [currentPlanIndex]
  );

  const handleSelectPlan = async (planId: PlanId) => {
    if (!user) {
      toast({
        variant: 'warning', title: 'Inicia sesión',
        description: 'Debes iniciar sesión para seleccionar un plan.',
      });
      router.push('/login');
      return;
    }

    if (planId === currentPlan && !DATAFAST_PRODUCCION) {
      toast({
        title: 'Plan actual',
        description: 'Ese ya es tu plan activo.',
      });
      return;
    }

    if (getPlanIndex(planId) < currentPlanIndex) {
      toast({
        variant: 'destructive',
        title: 'Cambio no permitido',
        description: 'Solo puedes avanzar a un plan superior desde esta pantalla.',
      });
      return;
    }

    if (DATAFAST_PRODUCCION) {
      // Renovar el mismo plan suma 30 días a la fecha de vencimiento actual.
      router.push(`/pricing/datafast-test?plan=${planId}`);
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

  return (
    <div className="mx-auto max-w-7xl px-4">
      <div className="mb-8 rounded-lg border bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-sm font-medium uppercase tracking-wide text-muted-foreground">Tu punto actual</p>
            <h2 className="text-2xl font-semibold text-foreground">
              Estás en el plan {PLANS.find((plan) => plan.id === currentPlan)?.name || 'Trial'}
            </h2>
            <p className="text-sm text-muted-foreground">
              Aquí solo verás mejoras posibles. No mostramos downgrade para evitar una desmejora del servicio.
            </p>
          </div>
          {nextUpgradePlan ? (
            <div className="rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 px-4 py-3 text-white">
              <p className="text-sm font-medium uppercase tracking-wide text-white/80">Siguiente nivel recomendado</p>
              <p className="text-lg font-semibold">
                Actualiza a {nextUpgradePlan.name} y desbloquea más capacidad operativa
              </p>
            </div>
          ) : (
            <div className="rounded-lg bg-emerald-50 px-4 py-3 text-emerald-700">
              <p className="text-sm font-medium uppercase tracking-wide">Nivel máximo activo</p>
              <p className="text-lg font-semibold">Ya estás en el plan más alto disponible</p>
            </div>
          )}
        </div>
      </div>

      <Carousel
        orientation={isVertical ? 'vertical' : 'horizontal'}
        opts={{
          align: 'start',
          loop: false,
        }}
        className="mx-auto w-full max-w-6xl"
      >
        <CarouselContent className={isVertical ? 'h-[720px]' : ''}>
          {visiblePlans.map((plan) => {
            const Icon = plan.icon;
            const isCurrentPlan = currentPlan === plan.id;
            const isNextUpgrade = nextUpgradePlan?.id === plan.id;

            return (
              <CarouselItem
                key={plan.id}
                className={
                  isVertical
                    ? 'basis-full'
                    : 'basis-[88%] sm:basis-[78%] md:basis-[58%] lg:basis-[46%] xl:basis-[38%]'
                }
              >
                <Card
                  className={`relative flex h-full min-h-[640px] flex-col overflow-hidden transition-all duration-300 hover:shadow-2xl md:min-h-[680px] ${
                    isCurrentPlan
                      ? 'border border-gray-300'
                      : isNextUpgrade
                        ? 'border-2 border-violet-500 shadow-xl'
                        : 'border border-gray-200 hover:border-blue-300'
                  }`}
                >
                  {isCurrentPlan ? (
                    <div className="absolute right-0 top-0 m-4">
                      <Badge variant="outline" className="border-green-500 text-green-600">
                        Plan actual
                      </Badge>
                    </div>
                  ) : null}

                  {isNextUpgrade ? (
                    <div className="absolute right-0 top-0 m-4">
                      <Badge className="border-0 bg-gradient-to-r from-violet-500 to-pink-500 text-white">
                        Actualiza al siguiente nivel
                      </Badge>
                    </div>
                  ) : null}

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
                      <span className="bg-gradient-to-r from-gray-900 to-gray-600 bg-clip-text text-5xl font-bold text-transparent">
                        {plan.price}
                      </span>
                      <span className="ml-1 text-lg font-medium text-gray-500">/mes</span>
                    </div>

                    {!isCurrentPlan ? (
                      <div className="mt-4 rounded-lg bg-muted/60 p-3 text-sm text-muted-foreground">
                        {isNextUpgrade
                          ? 'Este es el salto natural desde tu plan actual. Es la mejora más directa.'
                          : 'Este nivel queda disponible como mejora superior dentro de tu ruta de crecimiento.'}
                      </div>
                    ) : null}
                  </CardHeader>

                  <CardContent className="flex-1 pb-6">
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

                  <CardFooter className="mt-auto flex-col gap-2 pt-0">
                    <Button
                      className={`h-12 w-full text-base font-semibold transition-all ${
                        isCurrentPlan && !DATAFAST_PRODUCCION
                          ? 'cursor-not-allowed bg-gray-100 text-gray-400'
                          : isCurrentPlan
                            ? 'border border-blue-600 bg-white text-blue-700 hover:bg-blue-50'
                          : isNextUpgrade
                            ? 'bg-gradient-to-r from-violet-600 to-pink-600 text-white shadow-lg hover:from-violet-700 hover:to-pink-700'
                            : 'bg-gradient-to-r from-blue-600 to-blue-700 text-white hover:from-blue-700 hover:to-blue-800'
                      }`}
                      onClick={() => handleSelectPlan(plan.id)}
                      disabled={loading === plan.id || (isCurrentPlan && !DATAFAST_PRODUCCION)}
                    >
                      {loading === plan.id ? (
                        <>
                          <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                          Procesando...
                        </>
                      ) : isCurrentPlan ? (
                        DATAFAST_PRODUCCION ? 'Renovar 30 días' : 'Plan actual'
                      ) : (
                        <>
                          {plan.buttonText}
                          <ArrowUpRight className="ml-2 h-4 w-4" />
                        </>
                      )}
                    </Button>
                    {!isCurrentPlan && !DATAFAST_PRODUCCION ? (
                      plan.id === 'enterprise' ? (
                        <Button className="h-11 w-full" variant="outline" disabled>
                          Datafast prueba hasta $50
                        </Button>
                      ) : (
                        <Button asChild className="h-11 w-full border-blue-200 text-blue-700 hover:bg-blue-50" variant="outline">
                          <Link href={`/pricing/datafast-test?plan=${plan.id}`}>
                            <CreditCard className="mr-2 h-4 w-4" />
                            Pagar con Datafast prueba
                          </Link>
                        </Button>
                      )
                    ) : null}
                  </CardFooter>
                </Card>
              </CarouselItem>
            );
          })}
        </CarouselContent>

        <CarouselPrevious
          className={
            isVertical
              ? 'left-1/2 top-3 -translate-x-1/2 -translate-y-0 rotate-90'
              : '-left-3 md:-left-5'
          }
        />
        <CarouselNext
          className={
            isVertical
              ? 'bottom-3 left-1/2 -translate-x-1/2 translate-y-0 rotate-90'
              : '-right-3 md:-right-5'
          }
        />
      </Carousel>
    </div>
  );
}
