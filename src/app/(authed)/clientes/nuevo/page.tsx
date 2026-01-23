'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardFooter
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  UserPlus,
  Save,
  X,
} from 'lucide-react';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
  } from '@/components/ui/select';

export default function NuevoClientePage() {
  return (
    <div className="flex min-h-screen w-full flex-col bg-muted/40">
      <div className="flex-1 space-y-6 p-4 sm:p-6 md:p-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-headline text-3xl font-bold">
              Crear Nuevo Cliente
            </h1>
            <p className="text-muted-foreground">
              Añade un nuevo cliente a tu cartera.
            </p>
          </div>
          <Button variant="ghost" asChild>
            <Link href="/clientes">
              <X className="mr-2 h-4 w-4" />
              Cancelar
            </Link>
          </Button>
        </div>

        <Card>
          <CardHeader className="flex flex-row items-center gap-3">
            <UserPlus className="h-6 w-6" />
            <CardTitle className="font-headline text-xl">
              Información del Cliente
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form className="grid gap-6 md:grid-cols-2">
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="nombre">Nombre Completo o Razón Social *</Label>
                <Input id="nombre" placeholder="Ej: Tech Solutions Inc." />
              </div>

              <div className="space-y-2">
                <Label htmlFor="tipo-id">Tipo de Identificación</Label>
                <Select defaultValue="ruc">
                    <SelectTrigger id="tipo-id">
                        <SelectValue placeholder="Seleccionar tipo"/>
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="ruc">RUC</SelectItem>
                        <SelectItem value="cedula">Cédula</SelectItem>
                        <SelectItem value="pasaporte">Pasaporte</SelectItem>
                    </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="ruc">Número de Identificación *</Label>
                <Input id="ruc" placeholder="Ej: 0991234567001" />
              </div>

              <div className="space-y-2">
                <Label htmlFor="email">Correo Electrónico *</Label>
                <Input id="email" type="email" placeholder="Ej: contacto@techsolutions.com" />
              </div>

              <div className="space-y-2">
                <Label htmlFor="telefono">Teléfono</Label>
                <Input id="telefono" placeholder="Ej: 042555123" />
              </div>
              
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="direccion">Dirección</Label>
                <Textarea
                  id="direccion"
                  placeholder="Av. 9 de Octubre 100 y Malecón"
                  className="min-h-[80px]"
                />
              </div>

            </form>
          </CardContent>
          <CardFooter className="border-t px-6 py-4">
            <Button className="ml-auto bg-[#1e61f0] hover:bg-[#1e61f0]/90 rounded-[3px]">
              <Save className="mr-2 h-4 w-4" />
              Guardar Cliente
            </Button>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
