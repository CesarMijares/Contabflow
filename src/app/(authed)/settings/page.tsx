'use client';

import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardFooter,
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
import { User, Building, CreditCard, Save } from 'lucide-react';
import { Separator } from '@/components/ui/separator';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { Badge } from '@/components/ui/badge';

export default function SettingsPage() {
  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Configuración
            </h1>
            <p className="text-sm text-muted-foreground">
              Gestiona la información de tu empresa, perfil y plan.
            </p>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-2xl space-y-8">
          {/* Empresa Card */}
          <Card className="rounded-[5px]">
            <CardHeader className="flex-row items-center gap-3 space-y-0">
              <Building className="h-6 w-6" />
              <div>
                <CardTitle className="font-headline text-xl">
                  Información de la Empresa
                </CardTitle>
                <CardDescription>
                  Actualiza los datos de tu compañía.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="company-name">Nombre de la Empresa</Label>
                <Input
                  id="company-name"
                  defaultValue="Mi Empresa S.A."
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="company-ruc">RUC</Label>
                <Input id="company-ruc" defaultValue="0991234567001" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="company-currency">Moneda</Label>
                <Select defaultValue="usd">
                  <SelectTrigger id="company-currency">
                    <SelectValue placeholder="Seleccionar moneda" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="usd">USD - Dólar Americano</SelectItem>
                    <SelectItem value="eur">EUR - Euro</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
            <CardFooter className="border-t px-6 py-4">
              <Button className="ml-auto rounded-[3px]">
                <Save className="mr-2 h-4 w-4" />
                Guardar Cambios
              </Button>
            </CardFooter>
          </Card>

          {/* Usuario Card */}
          <Card className="rounded-[5px]">
            <CardHeader className="flex-row items-center gap-3 space-y-0">
              <User className="h-6 w-6" />
              <div>
                <CardTitle className="font-headline text-xl">
                  Perfil de Usuario
                </CardTitle>
                <CardDescription>
                  Gestiona los datos de tu cuenta.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="user-name">Nombre</Label>
                <Input id="user-name" defaultValue="John Doe" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="user-email">Correo Electrónico</Label>
                <Input
                  id="user-email"
                  type="email"
                  defaultValue="john.doe@example.com"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="user-password">Nueva Contraseña</Label>
                <Input
                  id="user-password"
                  type="password"
                  placeholder="Dejar en blanco para no cambiar"
                />
              </div>
            </CardContent>
            <CardFooter className="border-t px-6 py-4">
              <Button className="ml-auto rounded-[3px]">
                <Save className="mr-2 h-4 w-4" />
                Actualizar Perfil
              </Button>
            </CardFooter>
          </Card>

          {/* Plan Card */}
          <Card className="rounded-[5px]">
            <CardHeader className="flex-row items-center gap-3 space-y-0">
              <CreditCard className="h-6 w-6" />
              <div>
                <CardTitle className="font-headline text-xl">
                  Gestión del Plan
                </CardTitle>
                <CardDescription>
                  Consulta tu plan actual y opciones de mejora.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg border bg-background p-4">
                <div className="flex items-start justify-between">
                  <div className="space-y-0.5">
                    <p className="font-medium">Plan Actual</p>
                    <p className="text-sm text-muted-foreground">
                      Tu suscripción{' '}
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="font-semibold text-green-600 cursor-pointer hover:underline">
                              activa
                            </span>
                          </TooltipTrigger>
                          <TooltipContent className="bg-green-100 text-green-800 border-green-200">
                            <p>Tu plan se renovará automáticamente.</p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                      .
                    </p>
                  </div>
                  <Badge className="font-bold text-lg text-primary bg-primary/10 hover:bg-primary/20 border border-primary/20">
                    Starter
                  </Badge>
                </div>
                <Separator className="my-4" />
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Desde:</span>
                    <span className="font-medium text-green-600">
                      01 de Enero, 2024
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Hasta:</span>
                    <span className="font-medium text-green-600">
                      31 de Diciembre, 2024
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Costo:</span>
                     <Badge className="font-bold text-lg text-green-600 bg-green-600/10 hover:bg-green-600/20 border border-green-600/20">
                      30,00 $
                    </Badge>
                  </div>
                </div>
              </div>
            </CardContent>
            <CardFooter className="border-t px-6 py-4">
              <Button className="ml-auto rounded-[3px]" variant="secondary">
                Cambiar de Plan
              </Button>
            </CardFooter>
          </Card>
        </div>
      </main>
    </div>
  );
}
