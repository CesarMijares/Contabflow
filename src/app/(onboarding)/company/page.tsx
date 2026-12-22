'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { BOTON, CAMPO, ETIQUETA_CAMPO, Encabezado, Girando } from '@/components/auth/auth-ui';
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
        description: 'Tu empresa quedó lista para trabajar.',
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
    <div className="flex flex-col gap-6">
      <Encabezado titulo="Crea tu empresa">Después te hacemos 5 preguntas para dejar lista tu configuración de impuestos.</Encabezado>
        <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
          <div className="flex flex-col gap-2">
            <Label htmlFor="companyName" className={ETIQUETA_CAMPO}>Nombre de la empresa</Label>
            <Input
              id="companyName"
              value={formData.companyName}
              onChange={(event) =>
                setFormData((current) => ({
                  ...current,
                  companyName: event.target.value,
                }))
              }
              placeholder="Como la conocen tus clientes"
              className={CAMPO}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="country" className={ETIQUETA_CAMPO}>País</Label>
              <Select
                value={formData.country}
                onValueChange={(country) =>
                  setFormData((current) => ({ ...current, country }))
                }
              >
                <SelectTrigger id="country" className={CAMPO}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="EC">Ecuador</SelectItem>
                  <SelectItem value="CO">Colombia</SelectItem>
                  <SelectItem value="PE">Perú</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="currency" className={ETIQUETA_CAMPO}>Moneda</Label>
              <Select
                value={formData.currency}
                onValueChange={(currency) =>
                  setFormData((current) => ({ ...current, currency }))
                }
              >
                <SelectTrigger id="currency" className={CAMPO}>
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

          <button type="submit" className={BOTON} disabled={isSubmitting}>
            {isSubmitting && <Girando />}Crear empresa
          </button>
        </form>
    </div>
  );
}
