'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';
import { X, ArrowLeft, ArrowRight, Ban, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/contexts/auth-context';

type TourStep = {
  id: string;
  selector: string;
  title: string;
  description: string;
};

type ActiveTourStep = TourStep & {
  rect: DOMRect;
};

const LOCAL_STORAGE_KEY = 'contabflow-interactive-tour-v1';

const TOUR_STEPS: TourStep[] = [
  {
    id: 'dashboard-welcome',
    selector: '[data-tour="dashboard-welcome"]',
    title: 'Bienvenida',
    description:
      'Aqui tienes un resumen rapido del estado del sistema y accesos directos para arrancar.',
  },
  {
    id: 'sidebar-dashboard',
    selector: '[data-tour="sidebar-dashboard"]',
    title: 'Resumen',
    description:
      'Desde aqui vuelves al panel principal para revisar metricas, actividad y accesos frecuentes.',
  },
  {
    id: 'sidebar-sales',
    selector: '[data-tour="sidebar-ventas"]',
    title: 'Ventas',
    description:
      'Facturas, punto de venta, notas de crédito, guías y lo que te deben tus clientes. Pulsa el grupo para ver sus opciones.',
  },
  {
    id: 'sidebar-diary',
    selector: '[data-tour="sidebar-contabilidad"]',
    title: 'Contabilidad',
    description:
      'Libro diario, asientos, mayor, estados financieros y plan de cuentas. Casi todos los asientos se crean solos.',
  },
  {
    id: 'sidebar-inventory',
    selector: '[data-tour="sidebar-inventario"]',
    title: 'Inventario',
    description:
      'Aqui gestionas productos, costos, categorias y unidades base que luego se usan en produccion y facturacion.',
  },
  {
    id: 'dashboard-metrics',
    selector: '[data-tour="dashboard-metrics"]',
    title: 'Metricas clave',
    description:
      'Estas tarjetas muestran el pulso financiero del negocio y te permiten detectar actividad, crecimiento y carga operativa.',
  },
  {
    id: 'header-help',
    selector: '[data-tour="header-help"]',
    title: 'Ayuda rapida',
    description:
      'Tu guía de primeros pasos está en el Resumen y se marca sola. Para cualquier duda usa el botón «?» de abajo a la derecha: abre la ayuda de la pantalla donde estás. Con Ctrl + K buscas cualquier pantalla. Este recorrido puedes repetirlo desde este botón.',
  },
];

function hasStoredDecision() {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem(LOCAL_STORAGE_KEY) !== null;
}

function setStoredDecision(value: 'completed' | 'dismissed') {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(LOCAL_STORAGE_KEY, value);
}

export function InteractiveTour({
  manualOpenSignal = 0,
  blocked = false,
}: {
  manualOpenSignal?: number;
  /** Mientras sea true (p. ej. falta aceptar Términos) el recorrido no se abre. */
  blocked?: boolean;
}) {
  const pathname = usePathname();
  const { user, userProfile } = useAuth();

  const [isOpen, setIsOpen] = useState(false);
  const [isManual, setIsManual] = useState(false);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [resolvedSteps, setResolvedSteps] = useState<ActiveTourStep[]>([]);

  const wizard = useMemo(
    () => (userProfile?.wizard as Record<string, unknown> | undefined) ?? undefined,
    [userProfile?.wizard]
  );

  const shouldAutoOpen = useMemo(() => {
    if (blocked) return false;
    if (pathname !== '/dashboard') return false;
    if (!user || !userProfile) return false;
    if (hasStoredDecision()) return false;
    if (wizard?.interactiveTourDismissedAt || wizard?.interactiveTourCompletedAt) return false;
    return true;
  }, [blocked, pathname, user, userProfile, wizard]);

  const resolveSteps = useCallback(() => {
    const nextSteps = TOUR_STEPS.map((step) => {
      const element = document.querySelector(step.selector);
      if (!(element instanceof HTMLElement)) {
        return null;
      }

      return {
        ...step,
        rect: element.getBoundingClientRect(),
      };
    }).filter(Boolean) as ActiveTourStep[];

    setResolvedSteps(nextSteps);
    return nextSteps;
  }, []);

  const openTour = useCallback(
    (manual: boolean) => {
      const nextSteps = resolveSteps();
      if (!nextSteps.length) return;

      setIsManual(manual);
      setCurrentStepIndex(0);
      setResolvedSteps(nextSteps);
      setIsOpen(true);

      const firstElement = document.querySelector(nextSteps[0].selector);
      if (firstElement instanceof HTMLElement) {
        firstElement.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
      }
    },
    [resolveSteps]
  );

  const persistDecision = useCallback(
    async (field: 'interactiveTourDismissedAt' | 'interactiveTourCompletedAt') => {
      if (!user) return;
      const token = await user.getIdToken();
      const response = await fetch('/api/onboarding/tour', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ field }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        throw new Error(errorData?.error || 'No se pudo guardar el estado del recorrido.');
      }
    },
    [user]
  );

  const handleDismissForever = useCallback(async () => {
    setStoredDecision('dismissed');
    setIsOpen(false);
    setIsManual(false);
    await persistDecision('interactiveTourDismissedAt');
  }, [persistDecision]);

  const handleComplete = useCallback(async () => {
    setStoredDecision('completed');
    setIsOpen(false);
    setIsManual(false);
    await persistDecision('interactiveTourCompletedAt');
  }, [persistDecision]);

  const handleClose = useCallback(() => {
    setIsOpen(false);
    setIsManual(false);
  }, []);

  useEffect(() => {
    if (shouldAutoOpen) {
      const timer = window.setTimeout(() => openTour(false), 500);
      return () => window.clearTimeout(timer);
    }
  }, [openTour, shouldAutoOpen]);

  useEffect(() => {
    if (manualOpenSignal > 0 && !blocked) {
      openTour(true);
    }
    // Solo reacciona al clic en Ayuda, no al cambio de `blocked`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manualOpenSignal, openTour]);

  useEffect(() => {
    if (blocked) {
      setIsOpen(false);
      setIsManual(false);
    }
  }, [blocked]);

  useEffect(() => {
    if (!isOpen || resolvedSteps.length === 0) return;

    const updateRects = () => {
      setResolvedSteps((current) =>
        current
          .map((step) => {
            const element = document.querySelector(step.selector);
            if (!(element instanceof HTMLElement)) return null;
            return {
              ...step,
              rect: element.getBoundingClientRect(),
            };
          })
          .filter(Boolean) as ActiveTourStep[]
      );
    };

    window.addEventListener('resize', updateRects);
    window.addEventListener('scroll', updateRects, true);
    return () => {
      window.removeEventListener('resize', updateRects);
      window.removeEventListener('scroll', updateRects, true);
    };
  }, [isOpen, resolvedSteps.length]);

  const currentStep = resolvedSteps[currentStepIndex];

  useEffect(() => {
    if (!currentStep) return;
    const element = document.querySelector(currentStep.selector);
    if (element instanceof HTMLElement) {
      element.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
    }
  }, [currentStep]);

  if (!isOpen || !currentStep) {
    return null;
  }

  const spotlightStyle = {
    top: Math.max(currentStep.rect.top - 8, 8),
    left: Math.max(currentStep.rect.left - 8, 8),
    width: currentStep.rect.width + 16,
    height: currentStep.rect.height + 16,
  };

  const isLastStep = currentStepIndex === resolvedSteps.length - 1;

  return (
    <div className="fixed inset-0 z-[120]">
      <div className="absolute inset-0 bg-slate-950/45" />
      <div
        className="pointer-events-none absolute rounded-xl border-2 border-blue-400 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)] transition-all duration-200"
        style={spotlightStyle}
      />

      <Card className="pointer-events-auto absolute bottom-6 right-6 w-[min(92vw,26rem)] rounded-[8px] border shadow-2xl">
        <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm text-blue-600">
              <Sparkles className="h-4 w-4" />
              <span>
                Paso {currentStepIndex + 1} de {resolvedSteps.length}
                {isManual ? ' - recorrido manual' : ''}
              </span>
            </div>
            <CardTitle className="text-lg">{currentStep.title}</CardTitle>
          </div>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={handleClose}>
            <X className="h-4 w-4" />
          </Button>
        </CardHeader>

        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">{currentStep.description}</p>
          <div className="rounded-[6px] bg-slate-50 px-3 py-2 text-xs text-slate-600">
            Puedes cerrar este recorrido ahora, terminarlo completo o desactivarlo para no verlo otra vez automaticamente.
          </div>
        </CardContent>

        <CardFooter className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleDismissForever}>
              <Ban className="mr-2 h-4 w-4" />
              No mostrar mas
            </Button>
            <Button variant="ghost" size="sm" onClick={handleClose}>
              Omitir
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrentStepIndex((current) => Math.max(0, current - 1))}
              disabled={currentStepIndex === 0}
            >
              <ArrowLeft className="mr-2 h-4 w-4" />
              Atras
            </Button>

            {isLastStep ? (
              <Button size="sm" className="bg-[#1e61f0] hover:bg-[#1e61f0]/90" onClick={handleComplete}>
                Finalizar
              </Button>
            ) : (
              <Button
                size="sm"
                className="bg-[#1e61f0] hover:bg-[#1e61f0]/90"
                onClick={() =>
                  setCurrentStepIndex((current) =>
                    Math.min(resolvedSteps.length - 1, current + 1)
                  )
                }
              >
                Siguiente
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            )}
          </div>
        </CardFooter>
      </Card>
    </div>
  );
}
