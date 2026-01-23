'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Building,
  Loader2,
  Globe,
  Wallet,
  PartyPopper,
  ChevronLeft,
} from 'lucide-react';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useAuth } from '@/contexts/auth-context';
import {
  saveCompanyWizardStep,
  createCompany,
} from '@/services/company-service';
import { useToast } from '@/hooks/use-toast';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';

const WizardSkeleton = () => (
  <Card className="w-full max-w-lg">
    <CardHeader>
      <Skeleton className="h-8 w-3/4" />
      <Skeleton className="h-4 w-1/2" />
    </CardHeader>
    <CardContent>
      <Skeleton className="h-10 w-full" />
    </CardContent>
    <CardFooter>
      <Skeleton className="h-10 w-24" />
    </CardFooter>
  </Card>
);

const FinishingScreen = () => (
    <div className="w-full max-w-lg p-4">
    <Card>
      <CardHeader>
         <CardTitle className="font-headline text-2xl">Finalizando</CardTitle>
         <CardDescription>Estamos preparando tu espacio de trabajo...</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col items-center justify-center gap-4 py-8">
        <Loader2 className="h-12 w-12 animate-spin text-primary" />
        <p className="text-muted-foreground">Serás redirigido en breve.</p>
      </CardContent>
    </Card>
  </div>
)

export default function OnboardingCompanyPage() {
  const { userProfile, isLoading: isAuthLoading } = useAuth();
  const router = useRouter();
  const { toast } = useToast();
  const initialSetupDone = useRef(false);

  const [step, setStep] = useState(1);
  const [formData, setFormData] = useState({
    companyName: '',
    country: 'EC',
    currency: 'USD',
    plan: 'trial',
  });
  const [loading, setLoading] = useState(false);
  const [isFinishing, setIsFinishing] = useState(false);

  useEffect(() => {
    // This effect should only run the setup logic ONCE.
    if (isAuthLoading || !userProfile || initialSetupDone.current) {
      return;
    }

    // Mark setup as done to prevent this block from re-running.
    initialSetupDone.current = true;

    // --- ONE-TIME REDIRECTION & STATE RESTORATION LOGIC ---

    // 1. If user already has a company, get them out of the wizard.
    if (userProfile.activeCompanyId) {
      router.replace('/dashboard');
      return;
    }
    
    // 2. If they have saved progress, restore it and advance them to the next step.
    if (userProfile.wizard?.step) {
      const savedStep = userProfile.wizard.step;
      const nextStep = Math.min(savedStep + 1, 4); 
      setStep(nextStep);
      setFormData((prev) => ({ ...prev, ...userProfile.wizard.data }));
    } 
    // 3. If no wizard data, but they belong to companies, let them choose.
    else if (userProfile.companyIds && userProfile.companyIds.length > 0) {
      router.replace('/empresas');
    }
  }, [userProfile, isAuthLoading, router]);

  useEffect(() => {
    // This effect handles the final redirection after company creation is complete.
    if (isFinishing && userProfile?.activeCompanyId) {
      router.replace('/dashboard');
    }
  }, [isFinishing, userProfile, router]);


  const handleNext = async (currentStep: number) => {
    setLoading(true);
    try {
      await saveCompanyWizardStep(currentStep, formData);
      // Manually advance to the next step after successful save.
      setStep(step + 1);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo guardar el progreso. Inténtalo de nuevo.',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleFinish = async () => {
    setLoading(true);
    try {
      const result = await createCompany(formData);
      toast({
        title: '¡Empresa Creada!',
        description: 'Finalizando configuración, serás redirigido en un momento.',
      });
      setIsFinishing(true);
    } catch (error: any) {
       toast({
         variant: 'destructive',
         title: 'Error al crear la empresa',
         description:
           error.message || 'Ocurrió un error inesperado en el servidor. Revisa los logs de la función.',
       });
    } finally {
      setLoading(false);
    }
  };

  const Step1 = () => (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="company-name">Nombre de la Empresa</Label>
        <Input
          id="company-name"
          placeholder="El Nombre de tu Empresa"
          value={formData.companyName}
          onChange={(e) =>
            setFormData({ ...formData, companyName: e.target.value })
          }
          onKeyDown={(e) =>
            e.key === 'Enter' &&
            formData.companyName.trim() &&
            handleNext(1)
          }
        />
      </div>
      <Button
        className="w-full"
        onClick={() => handleNext(1)}
        disabled={loading || !formData.companyName.trim()}
      >
        {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
        Siguiente
      </Button>
    </div>
  );

  const Step2 = () => (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="country">País</Label>
          <Select
            value={formData.country}
            onValueChange={(value) => setFormData({ ...formData, country: value })}
          >
            <SelectTrigger id="country">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="EC">Ecuador</SelectItem>
              <SelectItem value="CO">Colombia</SelectItem>
              <SelectItem value="PE">Perú</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="currency">Moneda</Label>
          <Select
            value={formData.currency}
            onValueChange={(value) => setFormData({ ...formData, currency: value })}
          >
            <SelectTrigger id="currency">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="USD">USD - Dólar Americano</SelectItem>
              <SelectItem value="COP">COP - Peso Colombiano</SelectItem>
              <SelectItem value="PEN">PEN - Sol Peruano</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <Button
        className="w-full"
        onClick={() => handleNext(2)}
        disabled={loading}
      >
        {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
        Siguiente
      </Button>
    </div>
  );

  const Step3 = () => (
    <div className="space-y-4">
      <RadioGroup
        value={formData.plan}
        onValueChange={(value) => setFormData({ ...formData, plan: value })}
        className="space-y-2"
      >
        <Label
          htmlFor="plan-trial"
          className="flex items-center gap-4 rounded-md border p-4 hover:border-primary has-[input:checked]:border-primary"
        >
          <RadioGroupItem value="trial" id="plan-trial" />
          <div>
            <p className="font-semibold">Prueba (Trial)</p>
            <p className="text-sm text-muted-foreground">
              Explora las funciones básicas por 14 días.
            </p>
          </div>
        </Label>
        <Label
          htmlFor="plan-basic"
          className="flex items-center gap-4 rounded-md border p-4 hover:border-primary has-[input:checked]:border-primary"
        >
          <RadioGroupItem value="basic" id="plan-basic" />
          <div>
            <p className="font-semibold">Básico</p>
            <p className="text-sm text-muted-foreground">
              Ideal para freelancers y pequeñas empresas.
            </p>
          </div>
        </Label>
        <Label
          htmlFor="plan-pro"
          className="flex items-center gap-4 rounded-md border p-4 hover:border-primary has-[input:checked]:border-primary"
        >
          <RadioGroupItem value="pro" id="plan-pro" />
          <div>
            <p className="font-semibold">Profesional</p>
            <p className="text-sm text-muted-foreground">
              Funciones avanzadas para empresas en crecimiento.
            </p>
          </div>
        </Label>
      </RadioGroup>
      <Button
        className="w-full"
        onClick={() => handleNext(3)}
        disabled={loading}
      >
        {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
        Siguiente
      </Button>
    </div>
  );

  const Step4 = () => (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className="font-medium">Confirma los datos de tu empresa:</p>
        <div className="space-y-1 rounded-md border bg-muted/50 p-4 text-sm">
          <p>
            <strong className="w-24 inline-block">Nombre:</strong> {formData.companyName}
          </p>
          <p>
            <strong className="w-24 inline-block">País:</strong> {formData.country}
          </p>
          <p>
            <strong className="w-24 inline-block">Moneda:</strong> {formData.currency}
          </p>
          <p>
            <strong className="w-24 inline-block">Plan:</strong> {formData.plan}
          </p>
        </div>
      </div>
      <Button className="w-full" onClick={handleFinish} disabled={loading}>
        {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
        Finalizar y Crear Empresa
      </Button>
    </div>
  );

  if (isAuthLoading) {
    return (
      <div className="w-full max-w-lg p-4">
        <WizardSkeleton />
      </div>
    );
  }
  
  if (isFinishing) {
    return <FinishingScreen />;
  }

  const headers = [
    {
      icon: Building,
      title: 'Crea tu Empresa',
      description: 'Empecemos por darle un nombre a tu compañía.',
    },
    {
      icon: Globe,
      title: 'Define tu Región',
      description: 'Selecciona el país y la moneda principal de tus operaciones.',
    },
    {
      icon: Wallet,
      title: 'Elige tu Plan',
      description: 'Selecciona el plan que mejor se adapte a tus necesidades.',
    },
    {
      icon: PartyPopper,
      title: '¡Todo Listo!',
      description: 'Revisa los datos y prepárate para empezar.',
    },
  ];

  const currentHeader = headers[step - 1];
  const progress = (step / headers.length) * 100;
  
  if (!currentHeader) {
    return <WizardSkeleton />;
  }

  return (
    <div className="w-full max-w-lg p-4">
      <Card>
        <CardHeader>
          <div className="relative mb-4">
            <Progress value={progress} className="h-2" />
            {step > 1 && (
              <Button
                variant="ghost"
                size="icon"
                className="absolute -left-4 -top-1"
                onClick={() => setStep(step - 1)}
                disabled={loading}
              >
                <ChevronLeft className="h-5 w-5" />
              </Button>
            )}
          </div>
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
              <currentHeader.icon className="h-6 w-6 text-primary" />
            </div>
            <div>
              <CardTitle className="font-headline text-2xl">
                {currentHeader.title}
              </CardTitle>
              <CardDescription>{currentHeader.description}</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {step === 1 && <Step1 />}
          {step === 2 && <Step2 />}
          {step === 3 && <Step3 />}
          {step === 4 && <Step4 />}
        </CardContent>
      </Card>
    </div>
  );
}
