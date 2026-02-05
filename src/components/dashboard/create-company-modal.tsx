'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { createCompany } from '@/services/company-service';
import { useToast } from '@/hooks/use-toast';
import { Loader2 } from 'lucide-react';

interface CreateCompanyModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CreateCompanyModal({ open, onOpenChange }: CreateCompanyModalProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(1);
  const [formData, setFormData] = useState({
    companyName: '',
    country: 'EC',
    currency: 'USD',
    plan: 'trial',
  });

  const handleNext = () => {
    if (step < 3) {
      setStep(step + 1);
    }
  };

  const handleBack = () => {
    if (step > 1) {
      setStep(step - 1);
    }
  };

  const handleSubmit = async () => {
    setLoading(true);
    try {
      await createCompany(formData);
      
      toast({
        title: '¡Empresa Creada!',
        description: 'Tu empresa ha sido creada exitosamente.',
      });

      // Cerrar modal y recargar
      onOpenChange(false);
      router.refresh();
      
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al crear la empresa',
        description: error.message || 'Ocurrió un error inesperado.',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Crear tu Empresa</DialogTitle>
          <DialogDescription>
            {step === 1 && 'Ingresa el nombre de tu empresa'}
            {step === 2 && 'Configura tu región y moneda'}
            {step === 3 && 'Elige tu plan'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {/* PASO 1: Nombre */}
          {step === 1 && (
            <div className="space-y-2">
              <Label htmlFor="company-name">Nombre de la Empresa</Label>
              <Input
                id="company-name"
                placeholder="Mi Empresa"
                value={formData.companyName}
                onChange={(e) => setFormData({ ...formData, companyName: e.target.value })}
              />
            </div>
          )}

          {/* PASO 2: País y Moneda */}
          {step === 2 && (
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
                    <SelectItem value="USD">USD</SelectItem>
                    <SelectItem value="COP">COP</SelectItem>
                    <SelectItem value="PEN">PEN</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {/* PASO 3: Plan */}
          {step === 3 && (
            <RadioGroup
              value={formData.plan}
              onValueChange={(value) => setFormData({ ...formData, plan: value })}
              className="space-y-2"
            >
              <Label className="flex items-center gap-4 rounded-md border p-4 cursor-pointer hover:border-primary has-[:checked]:border-primary">
                <RadioGroupItem value="trial" id="plan-trial" />
                <div>
                  <p className="font-semibold">Prueba (Trial)</p>
                  <p className="text-sm text-muted-foreground">14 días gratis</p>
                </div>
              </Label>
              <Label className="flex items-center gap-4 rounded-md border p-4 cursor-pointer hover:border-primary has-[:checked]:border-primary">
                <RadioGroupItem value="basic" id="plan-basic" />
                <div>
                  <p className="font-semibold">Básico</p>
                  <p className="text-sm text-muted-foreground">Para pequeñas empresas</p>
                </div>
              </Label>
              <Label className="flex items-center gap-4 rounded-md border p-4 cursor-pointer hover:border-primary has-[:checked]:border-primary">
                <RadioGroupItem value="pro" id="plan-pro" />
                <div>
                  <p className="font-semibold">Profesional</p>
                  <p className="text-sm text-muted-foreground">Funciones avanzadas</p>
                </div>
              </Label>
            </RadioGroup>
          )}
        </div>

        <div className="flex justify-between gap-2">
          {step > 1 && (
            <Button variant="outline" onClick={handleBack} disabled={loading}>
              Atrás
            </Button>
          )}
          
          {step < 3 ? (
            <Button 
              onClick={handleNext} 
              disabled={!formData.companyName.trim()}
              className="ml-auto"
            >
              Siguiente
            </Button>
          ) : (
            <Button onClick={handleSubmit} disabled={loading} className="ml-auto">
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Creando...
                </>
              ) : (
                'Crear Empresa'
              )}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}