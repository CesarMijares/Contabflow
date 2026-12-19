'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { createCompany } from '@/services/company-service';

export default function CompanyOnboardingPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    companyName: '',
    country: 'EC',
    currency: 'USD',
    plan: 'trial',
  });

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!formData.companyName.trim()) {
      toast({
        variant: 'destructive',
        title: 'Nombre requerido',
        description: 'Ingresa el nombre de tu empresa.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      await createCompany({
        ...formData,
        companyName: formData.companyName.trim(),
      });

      toast({
        title: 'Empresa creada',
        description: 'Tu empresa quedo lista para trabajar.',
      });
      // Paso siguiente: el asistente tributario (se puede omitir y volver desde Configuración fiscal).
      router.replace('/configuracion-fiscal/asistente?origen=crear-empresa');
      router.refresh();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al crear la empresa',
        description: error.message || 'No se pudo crear la empresa.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card className="w-full max-w-md rounded-[5px]">
      <CardHeader>
        <CardTitle>Crear Empresa</CardTitle>
        <CardDescription>
          Registra tu primera empresa para activar el espacio de trabajo.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={handleSubmit}>
          <div className="space-y-2">
            <Label htmlFor="companyName">Nombre de la Empresa</Label>
            <Input
              id="companyName"
              value={formData.companyName}
              onChange={(event) =>
                setFormData((current) => ({
                  ...current,
                  companyName: event.target.value,
                }))
              }
              placeholder="Mi Empresa"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="country">Pais</Label>
              <Select
                value={formData.country}
                onValueChange={(country) =>
                  setFormData((current) => ({ ...current, country }))
                }
              >
                <SelectTrigger id="country">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="EC">Ecuador</SelectItem>
                  <SelectItem value="CO">Colombia</SelectItem>
                  <SelectItem value="PE">Peru</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="currency">Moneda</Label>
              <Select
                value={formData.currency}
                onValueChange={(currency) =>
                  setFormData((current) => ({ ...current, currency }))
                }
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

          <Button
            type="submit"
            className="w-full rounded-[3px]"
            disabled={isSubmitting}
          >
            {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Crear Empresa
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
