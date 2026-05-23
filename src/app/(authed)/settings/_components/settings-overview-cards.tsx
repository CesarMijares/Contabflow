import Link from 'next/link';
import { AlertTriangle, Building, CalendarDays, CreditCard, Save, User } from 'lucide-react';
import { formatPlanName } from '@/lib/access-control';
import { formatPlanDate } from '@/lib/billing';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import type { Company } from '../_lib/settings-utils';

type UserProfileSummary = {
  name?: string | null;
  email?: string | null;
  role?: string | null;
  status?: string | null;
  subscriptionStatus?: string | null;
};

type SettingsOverviewCardsProps = {
  company: Company | null;
  userProfile?: UserProfileSummary | null;
  isLoading: boolean;
  activeCompanyId: string;
  expired: boolean;
  remainingDays: number | null;
};

export function SettingsOverviewCards({
  company,
  userProfile,
  isLoading,
  activeCompanyId,
  expired,
  remainingDays,
}: SettingsOverviewCardsProps) {
  return (
    <>
      <Card>
        <CardHeader className="flex-row items-center gap-3 space-y-0">
          <Building className="h-6 w-6" />
          <div>
            <CardTitle className="font-headline text-xl">Información de la empresa</CardTitle>
            <CardDescription>Datos base usados por los módulos operativos.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div>
            <p className="text-sm text-muted-foreground">Nombre</p>
            <div className="font-medium text-foreground">
              {isLoading ? <Skeleton className="h-5 w-36" /> : company?.name || 'No definido'}
            </div>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">RUC</p>
            <div className="font-medium text-foreground">
              {isLoading ? <Skeleton className="h-5 w-28" /> : company?.ruc || 'No definido'}
            </div>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Moneda</p>
            <div className="font-medium text-foreground">
              {isLoading ? <Skeleton className="h-5 w-20" /> : company?.currency || 'USD'}
            </div>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Empresa activa</p>
            <p className="font-medium text-foreground">{activeCompanyId || 'No definida'}</p>
          </div>
        </CardContent>
      </Card>

      <Card id="perfil-usuario">
        <CardHeader className="flex-row items-center gap-3 space-y-0">
          <User className="h-6 w-6" />
          <div>
            <CardTitle className="font-headline text-xl">Perfil de usuario</CardTitle>
            <CardDescription>Resumen del acceso con el que estás operando.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div>
            <p className="text-sm text-muted-foreground">Nombre</p>
            <p className="font-medium text-foreground">{userProfile?.name || 'No definido'}</p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Correo</p>
            <p className="font-medium text-foreground">{userProfile?.email || 'No definido'}</p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Rol</p>
            <p className="font-medium capitalize text-foreground">{userProfile?.role || 'No definido'}</p>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Estado</p>
            <p className="font-medium capitalize text-foreground">{userProfile?.status || 'No definido'}</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center gap-3 space-y-0">
          <CreditCard className="h-6 w-6" />
          <div>
            <CardTitle className="font-headline text-xl">Gestión del plan</CardTitle>
            <CardDescription>Vigencia real desde activación y estado actual de la suscripción.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg border bg-background p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="font-medium">Plan actual</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge className="border border-primary/20 bg-primary/10 text-primary hover:bg-primary/20">
                    {formatPlanName(((company?.plan as 'trial' | 'basic' | 'pro' | 'enterprise' | undefined) ?? 'trial'))}
                  </Badge>
                  <Badge variant="outline" className={expired ? 'border-red-500 text-red-600' : ''}>
                    {(company?.subscriptionStatus || userProfile?.subscriptionStatus || 'trialing').toString()}
                  </Badge>
                </div>
              </div>
              {expired ? (
                <div className="flex items-center gap-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                  <AlertTriangle className="h-4 w-4" />
                  Plan vencido
                </div>
              ) : null}
            </div>

            <div className="mt-4 grid gap-4 md:grid-cols-3">
              <div>
                <p className="text-sm text-muted-foreground">Activado</p>
                <div className="font-medium text-foreground">
                  {isLoading ? <Skeleton className="h-5 w-28" /> : formatPlanDate(company?.planActivatedAt)}
                </div>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Vence</p>
                <div className="font-medium text-foreground">
                  {isLoading ? <Skeleton className="h-5 w-28" /> : formatPlanDate(company?.planExpiresAt)}
                </div>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Días restantes</p>
                <p className={`font-medium ${expired ? 'text-red-600' : 'text-foreground'}`}>
                  {remainingDays === null ? 'No definido' : remainingDays}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-lg bg-muted/50 p-4 text-sm text-muted-foreground">
            <div className="mb-2 flex items-center gap-2 font-medium text-foreground">
              <CalendarDays className="h-4 w-4" />
              Vigencia operativa
            </div>
            <p>
              La fecha de vencimiento se calcula desde la activación real del plan, ya sea por Stripe o por aprobación administrativa de un depósito o transferencia.
            </p>
          </div>
        </CardContent>
        <CardFooter className="border-t px-6 py-4">
          <Button asChild className="ml-auto">
            <Link href="/pricing">
              <Save className="mr-2 h-4 w-4" />
              Ver planes
            </Link>
          </Button>
        </CardFooter>
      </Card>
    </>
  );
}
