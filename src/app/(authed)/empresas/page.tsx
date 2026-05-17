'use client';

import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Building,
  Check,
  Edit,
  Loader2,
  Plus,
  Power,
  ShieldCheck,
} from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { normalizeEcuadorRuc, validateEcuadorRuc } from '@/lib/ecuador-ruc';
import { createCompany } from '@/services/company-service';

type Company = {
  id: string;
  name: string;
  legalName?: string;
  ruc?: string;
  country?: string;
  currency?: string;
  status?: string;
  plan?: string;
  subscriptionStatus?: string;
  planExpiresAt?: unknown;
  ownerId?: string;
};

type CompanyForm = {
  name: string;
  legalName: string;
  ruc: string;
  country: string;
  currency: string;
};

const COUNTRY_LABELS: Record<string, string> = {
  EC: 'Ecuador',
  CO: 'Colombia',
  PE: 'Peru',
};

const PLAN_LABELS: Record<string, string> = {
  trial: 'Prueba',
  basic: 'Basico',
  pro: 'Profesional',
  enterprise: 'Empresarial',
};

function emptyForm(): CompanyForm {
  return {
    name: '',
    legalName: '',
    ruc: '',
    country: 'EC',
    currency: 'USD',
  };
}

function formatDate(value: unknown) {
  if (!value) return 'Sin vencimiento';

  const maybeTimestamp = value as { toDate?: () => Date };
  const date = typeof maybeTimestamp.toDate === 'function'
    ? maybeTimestamp.toDate()
    : new Date(String(value));

  if (Number.isNaN(date.getTime())) return 'Sin vencimiento';

  return new Intl.DateTimeFormat('es-EC', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

export default function EmpresasPage() {
  const router = useRouter();
  const { toast } = useToast();
  const { user, userProfile, isLoading: isAuthLoading, refreshUserProfile } = useAuth();

  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CompanyForm>(emptyForm());
  const [editForm, setEditForm] = useState<CompanyForm>(emptyForm());
  const [editingCompany, setEditingCompany] = useState<Company | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isMigrating, setIsMigrating] = useState(false);
  const [isSelecting, setIsSelecting] = useState<string | null>(null);
  const [isTogglingStatus, setIsTogglingStatus] = useState<string | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [areCompaniesLoading, setAreCompaniesLoading] = useState(true);

  const loadCompanies = useCallback(async () => {
    if (!user || !userProfile?.companyIds?.length) {
      setCompanies([]);
      setAreCompaniesLoading(false);
      return;
    }

    try {
      setAreCompaniesLoading(true);
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/company/list?companyIds=${encodeURIComponent(userProfile.companyIds.join(','))}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'No se pudieron cargar las empresas.');
      }
      setCompanies((result?.companies ?? []) as Company[]);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudieron cargar las empresas',
        description: error.message || 'Verifica tus permisos y vuelve a intentarlo.',
      });
    } finally {
      setAreCompaniesLoading(false);
    }
  }, [toast, user, userProfile?.companyIds]);

  useEffect(() => {
    void loadCompanies();
  }, [loadCompanies]);

  const activeCompany = useMemo(
    () => companies?.find((company) => company.id === userProfile?.activeCompanyId) ?? null,
    [companies, userProfile?.activeCompanyId]
  );

  const canManageActiveCompany = ['owner', 'admin'].includes(userProfile?.role ?? '');
  const activeCompaniesCount = companies.filter((company) => company.status !== 'inactive').length;
  const inactiveCompaniesCount = companies.filter((company) => company.status === 'inactive').length;

  useEffect(() => {
    if (!isCreateDialogOpen) {
      setCreateForm(emptyForm());
    }
  }, [isCreateDialogOpen]);

  const handleCreateCompany = async () => {
    if (!createForm.name.trim()) {
      toast({
        variant: 'destructive',
        title: 'Nombre requerido',
        description: 'Ingresa el nombre comercial de la empresa.',
      });
      return;
    }
    const rucValidation = validateEcuadorRuc(createForm.ruc);
    if (!rucValidation.ok) {
      toast({
        variant: 'destructive',
        title: 'RUC invalido',
        description: rucValidation.message || 'Revisa el RUC ingresado.',
      });
      return;
    }

    setIsCreating(true);
    try {
      await createCompany({
        companyName: createForm.name.trim(),
        legalName: createForm.legalName.trim(),
        ruc: rucValidation.value,
        country: createForm.country,
        currency: createForm.currency,
        plan: 'trial',
      });

      toast({
        title: 'Empresa creada',
        description: `${createForm.name.trim()} fue creada y seleccionada como activa.`,
      });
      setIsCreateDialogOpen(false);
      router.push('/dashboard');
      router.refresh();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al crear la empresa',
        description: error.message || 'No se pudo crear la empresa.',
      });
    } finally {
      setIsCreating(false);
    }
  };

  const handleSelectCompany = async (companyId: string) => {
    if (!user) return;

    setIsSelecting(companyId);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/company/select', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ companyId }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo seleccionar la empresa.');

      toast({
        title: 'Empresa activa actualizada',
        description: 'El sistema trabajara con la empresa seleccionada.',
      });
      await refreshUserProfile();
      router.push('/dashboard');
      router.refresh();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al seleccionar',
        description: error.message || 'No se pudo seleccionar la empresa.',
      });
      setIsSelecting(null);
    }
  };

  const openEditDialog = (company: Company) => {
    setEditingCompany(company);
    setEditForm({
      name: company.name || '',
      legalName: company.legalName || '',
      ruc: company.ruc || '',
      country: company.country || 'EC',
      currency: company.currency || 'USD',
    });
    setIsEditDialogOpen(true);
  };

  const handleSaveCompany = async () => {
    if (!user || !editingCompany || !canManageActiveCompany) return;

    if (!editForm.name.trim()) {
      toast({
        variant: 'destructive',
        title: 'Nombre requerido',
        description: 'Ingresa el nombre comercial de la empresa.',
      });
      return;
    }
    const rucValidation = validateEcuadorRuc(editForm.ruc);
    if (!rucValidation.ok) {
      toast({
        variant: 'destructive',
        title: 'RUC invalido',
        description: rucValidation.message || 'Revisa el RUC ingresado.',
      });
      return;
    }

    setIsSaving(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/company/update', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          companyId: editingCompany.id,
          name: editForm.name.trim(),
          legalName: editForm.legalName.trim(),
          ruc: rucValidation.value,
          country: editForm.country,
          currency: editForm.currency,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo guardar la empresa.');

      toast({
        title: 'Empresa actualizada',
        description: 'Los datos generales fueron guardados.',
      });
      setIsEditDialogOpen(false);
      await loadCompanies();
    } catch (error: any) {
      console.error('Error updating company:', error);
      toast({
        variant: 'destructive',
        title: 'No se pudo guardar',
        description: error.message || 'Verifica tus permisos y vuelve a intentarlo.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleMigrateCompanies = async () => {
    if (!user) return;

    setIsMigrating(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/company/migrate', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo reparar la informacion.');
      }

      toast({
        title: 'Empresas verificadas',
        description: `Se revisaron ${result.companiesChecked} empresas y ${result.accountsUpdated} cuentas contables.`,
      });
      await loadCompanies();
      router.refresh();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'No se pudo reparar',
        description: error.message || 'Intentalo nuevamente.',
      });
    } finally {
      setIsMigrating(false);
    }
  };

  const handleToggleStatus = async (company: Company) => {
    if (!user || !canManageActiveCompany) return;

    const nextStatus = company.status === 'inactive' ? 'active' : 'inactive';
    const isCurrentActiveCompany = company.id === userProfile?.activeCompanyId;
    const replacementCompany = companies.find(
      (candidate) => candidate.id !== company.id && candidate.status !== 'inactive'
    );

    if (nextStatus === 'inactive' && isCurrentActiveCompany && !replacementCompany) {
      toast({
        variant: 'destructive',
        title: 'No se puede inactivar',
        description: 'Antes debes tener otra empresa activa disponible para seguir operando.',
      });
      return;
    }

    setIsTogglingStatus(company.id);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/company/status', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ companyId: company.id, status: nextStatus }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || 'No se pudo cambiar el estado.');

      toast({
        title: nextStatus === 'active' ? 'Empresa activada' : 'Empresa inactivada',
        description: 'El estado de la empresa fue actualizado.',
      });
      await loadCompanies();
      router.refresh();
    } catch (error: any) {
      console.error('Error toggling company status:', error);
      toast({
        variant: 'destructive',
        title: 'No se pudo cambiar el estado',
        description: error.message || 'Verifica tus permisos y vuelve a intentarlo.',
      });
    } finally {
      setIsTogglingStatus(null);
    }
  };

  const isLoading = isAuthLoading || areCompaniesLoading;

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Mis Empresas
            </h1>
            <p className="text-sm text-muted-foreground">
              Administra empresas, datos fiscales y la empresa activa.
            </p>
          </div>
        </div>

        <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
          <DialogTrigger asChild>
            <Button className="rounded-[3px]">
              <Plus className="mr-2 h-4 w-4" />
              Crear Empresa
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[520px]">
            <DialogHeader>
              <DialogTitle className="font-headline text-xl">Crear Empresa</DialogTitle>
              <DialogDescription>
                Registra los datos base. Luego podras completar la configuracion fiscal.
              </DialogDescription>
            </DialogHeader>

            <CompanyFormFields form={createForm} onChange={setCreateForm} />

            <DialogFooter>
              <Button variant="outline" onClick={() => setIsCreateDialogOpen(false)}>
                Cancelar
              </Button>
              <Button onClick={handleCreateCompany} disabled={isCreating || !createForm.name.trim()}>
                {isCreating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Crear
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-5xl space-y-6">
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardContent className="flex items-center justify-between p-5">
                <div>
                  <p className="text-sm text-muted-foreground">Empresas</p>
                  <p className="text-2xl font-bold">{companies?.length ?? 0}</p>
                </div>
                <Building className="h-7 w-7 text-primary" />
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center justify-between p-5">
                <div>
                  <p className="text-sm text-muted-foreground">Activas</p>
                  <p className="text-2xl font-bold">{activeCompaniesCount}</p>
                </div>
                <ShieldCheck className="h-7 w-7 text-emerald-600" />
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center justify-between p-5">
                <div>
                  <p className="text-sm text-muted-foreground">Inactivas</p>
                  <p className="text-2xl font-bold">{inactiveCompaniesCount}</p>
                </div>
                <Power className="h-7 w-7 text-amber-600" />
              </CardContent>
            </Card>
          </div>

          <Card className="rounded-[5px]">
            <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-semibold">Mantenimiento de datos</h2>
                <p className="text-sm text-muted-foreground">
                  Normaliza empresas existentes y completa campos contables base faltantes.
                </p>
              </div>
              <Button variant="outline" onClick={handleMigrateCompanies} disabled={isMigrating}>
                {isMigrating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Verificar empresas
              </Button>
            </CardContent>
          </Card>

          {activeCompany && (
            <Card className="rounded-[5px] border-primary/30 bg-primary/5">
              <CardHeader>
                <CardTitle className="text-lg">Empresa activa</CardTitle>
                <CardDescription>
                  Todos los modulos trabajan actualmente con esta empresa.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                <InfoItem label="Nombre" value={activeCompany.name} />
                <InfoItem label="RUC" value={activeCompany.ruc || 'Sin registrar'} />
                <InfoItem label="Plan" value={PLAN_LABELS[activeCompany.plan || 'trial'] || activeCompany.plan || 'Prueba'} />
                <InfoItem label="Vence" value={formatDate(activeCompany.planExpiresAt)} />
              </CardContent>
            </Card>
          )}

          <div className="space-y-4">
            {isLoading ? (
              Array.from({ length: 3 }).map((_, index) => (
                <Card key={index} className="rounded-[5px]">
                  <CardContent className="p-5">
                    <Skeleton className="h-20 w-full" />
                  </CardContent>
                </Card>
              ))
            ) : companies && companies.length > 0 ? (
              companies.map((company) => {
                const isActive = company.id === userProfile?.activeCompanyId;
                const isInactive = company.status === 'inactive';
                const canEditThisCompany = isActive && canManageActiveCompany;

                return (
                  <Card
                    key={company.id}
                    className="rounded-[5px] transition-all hover:border-primary hover:shadow-md"
                  >
                    <CardContent className="p-5">
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                        <div className="flex min-w-0 items-start gap-4">
                          <div className="rounded-md bg-muted p-3">
                            <Building className="h-6 w-6 text-muted-foreground" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h2 className="truncate text-lg font-semibold">{company.name}</h2>
                              {isActive && (
                                <Badge className="rounded-sm bg-green-100 text-green-800">
                                  Activa
                                </Badge>
                              )}
                              <Badge
                                variant="outline"
                                className={isInactive ? 'border-amber-200 bg-amber-50 text-amber-700' : ''}
                              >
                                {isInactive ? 'Inactiva' : 'Operativa'}
                              </Badge>
                            </div>
                            <div className="mt-2 grid gap-1 text-sm text-muted-foreground sm:grid-cols-2 lg:grid-cols-4">
                              <span>RUC: {company.ruc || 'Sin registrar'}</span>
                              <span>Pais: {COUNTRY_LABELS[company.country || 'EC'] || company.country}</span>
                              <span>Moneda: {company.currency || 'USD'}</span>
                              <span>Plan: {PLAN_LABELS[company.plan || 'trial'] || company.plan || 'Prueba'}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                          {canEditThisCompany && (
                            <>
                              <div className="flex items-center gap-2 rounded-md border px-3 py-2">
                                <Switch
                                  checked={!isInactive}
                                  disabled={isTogglingStatus === company.id}
                                  onCheckedChange={() => void handleToggleStatus(company)}
                                />
                                <span className="text-sm">{isInactive ? 'Inactiva' : 'Activa'}</span>
                              </div>
                              <Button variant="outline" size="sm" onClick={() => openEditDialog(company)}>
                                <Edit className="mr-2 h-4 w-4" />
                                Editar
                              </Button>
                            </>
                          )}

                          <Button
                            size="sm"
                            onClick={() => void handleSelectCompany(company.id)}
                            disabled={isSelecting !== null || isActive || isInactive}
                          >
                            {isSelecting === company.id ? (
                              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            ) : (
                              <Check className="mr-2 h-4 w-4" />
                            )}
                            Seleccionar
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            ) : (
              <Card className="rounded-[5px]">
                <CardContent className="flex flex-col items-center justify-center gap-4 p-8 text-center">
                  <Building className="h-12 w-12 text-muted-foreground" />
                  <h3 className="text-xl font-semibold text-foreground">
                    No perteneces a ninguna empresa
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Crea tu primera empresa para empezar a gestionar tu contabilidad.
                  </p>
                  <Button onClick={() => setIsCreateDialogOpen(true)} className="rounded-[3px]">
                    <Plus className="mr-2 h-4 w-4" />
                    Crear Primera Empresa
                  </Button>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </main>

      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle className="font-headline text-xl">Editar Empresa</DialogTitle>
            <DialogDescription>
              Actualiza los datos generales de la empresa activa.
            </DialogDescription>
          </DialogHeader>

          <CompanyFormFields form={editForm} onChange={setEditForm} />

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsEditDialogOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleSaveCompany} disabled={isSaving || !editForm.name.trim()}>
              {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Guardar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function InfoItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="font-medium">{value}</p>
    </div>
  );
}

function CompanyFormFields({
  form,
  onChange,
}: {
  form: CompanyForm;
  onChange: Dispatch<SetStateAction<CompanyForm>>;
}) {
  return (
    <div className="grid gap-4 py-4">
      <div className="space-y-2">
        <Label htmlFor="company-name">Nombre comercial *</Label>
        <Input
          id="company-name"
          value={form.name}
          onChange={(event) => onChange((current) => ({ ...current, name: event.target.value }))}
          placeholder="Mi Empresa"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="legal-name">Razon social</Label>
        <Input
          id="legal-name"
          value={form.legalName}
          onChange={(event) => onChange((current) => ({ ...current, legalName: event.target.value }))}
          placeholder="Mi Empresa S.A."
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="ruc">RUC</Label>
        <Input
          id="ruc"
          value={form.ruc}
          onChange={(event) =>
            onChange((current) => ({ ...current, ruc: normalizeEcuadorRuc(event.target.value) }))
          }
          placeholder="1790012345001"
          maxLength={13}
        />
        <p className="text-xs text-muted-foreground">
          Ecuador usa RUC de 13 digitos numericos para personas naturales y sociedades.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label>Pais</Label>
          <Select
            value={form.country}
            onValueChange={(country) => onChange((current) => ({ ...current, country }))}
          >
            <SelectTrigger>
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
          <Label>Moneda</Label>
          <Select
            value={form.currency}
            onValueChange={(currency) => onChange((current) => ({ ...current, currency }))}
          >
            <SelectTrigger>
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
    </div>
  );
}
