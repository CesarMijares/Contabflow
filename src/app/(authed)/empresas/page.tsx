'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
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
import { Plus, Building, Check, Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/contexts/auth-context';
import { useCollection, useFirebase, useMemoFirebase } from '@/firebase';
import { doc, collection, query, where, getDoc, updateDoc, documentId } from 'firebase/firestore';
import { Skeleton } from '@/components/ui/skeleton';
import { createNewCompany } from '@/services/company-service';
import { useToast } from '@/hooks/use-toast';

type Company = {
  id: string;
  name: string;
  role?: string; // Role might be added dynamically
};

export default function EmpresasPage() {
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [newCompanyName, setNewCompanyName] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [isSelecting, setIsSelecting] = useState<string | null>(null);
  const { toast } = useToast();
  const router = useRouter();

  const { user, userProfile, isLoading: isAuthLoading } = useAuth();
  const { firestore } = useFirebase();

  const companiesQuery = useMemoFirebase(() => {
    if (!firestore || !userProfile?.companyIds?.length) return null;
    return query(
      collection(firestore, 'companies'),
      where(documentId(), 'in', userProfile.companyIds)
    );
  }, [firestore, userProfile?.companyIds]);

  const { data: companies, isLoading: areCompaniesLoading } = useCollection<Company>(companiesQuery);

  const handleCreateCompany = async () => {
    if (!newCompanyName.trim()) return;

    setIsCreating(true);
    try {
      await createNewCompany(newCompanyName);
      toast({
        title: '¡Empresa Creada!',
        description: `${newCompanyName} ha sido creada y seleccionada como activa.`,
      });
      setIsCreateDialogOpen(false);
      setNewCompanyName('');
      router.push('/dashboard');
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al crear la empresa',
        description:
          error.message || 'No se pudo crear la empresa. Inténtalo de nuevo.',
      });
    } finally {
      setIsCreating(false);
    }
  };

  const handleSelectCompany = async (companyId: string) => {
    if (!firestore || !user) return;
    setIsSelecting(companyId);
    try {
      const userRef = doc(firestore, 'users', user.uid);
      const companyUserRef = doc(firestore, 'companies', companyId, 'users', user.uid);

      const companyUserSnap = await getDoc(companyUserRef);
      const role = companyUserSnap.data()?.role || null;
      
      await updateDoc(userRef, {
        activeCompanyId: companyId,
        role: role,
      });

      router.push('/dashboard');

    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al seleccionar',
        description: 'No se pudo seleccionar la empresa.'
      })
      setIsSelecting(null);
    }
  }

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
              Selecciona una empresa para trabajar o crea una nueva.
            </p>
          </div>
        </div>
        <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
           <DialogTrigger asChild>
                <Button
                  onClick={() => setIsCreateDialogOpen(true)}
                  className="rounded-[3px]"
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Crear Nueva Empresa
                </Button>
              </DialogTrigger>
          <DialogContent className="sm:max-w-[425px]">
            <DialogHeader>
              <DialogTitle className="font-headline text-xl">
                Crear Nueva Empresa
              </DialogTitle>
              <DialogDescription>
                Ingresa el nombre de tu nueva empresa. Serás el propietario por
                defecto.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="name" className="text-right">
                  Nombre
                </Label>
                <Input
                  id="name"
                  value={newCompanyName}
                  onChange={(e) => setNewCompanyName(e.target.value)}
                  className="col-span-3"
                  placeholder="El Nombre de tu Empresa"
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="submit"
                onClick={handleCreateCompany}
                disabled={!newCompanyName || isCreating}
              >
                {isCreating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Crear
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-2xl space-y-4">
          {isLoading ? (
            Array.from({length: 2}).map((_, i) => (
              <Card key={i} className="rounded-[5px]">
                <CardHeader className="flex flex-row items-center justify-between p-4">
                  <div className="flex items-center gap-4">
                    <Skeleton className="h-12 w-12 rounded-md" />
                    <div>
                      <Skeleton className="h-6 w-48" />
                      <Skeleton className="mt-2 h-4 w-32" />
                    </div>
                  </div>
                  <Skeleton className="h-8 w-8" />
                </CardHeader>
              </Card>
            ))
          ) : companies && companies.length > 0 ? (
            companies.map(company => (
              <Card
                key={company.id}
                className="rounded-[5px] transition-all hover:shadow-md hover:border-primary"
              >
                <CardHeader className="flex flex-row items-center justify-between p-4">
                  <div className="flex items-center gap-4">
                    <div className="rounded-md bg-muted p-3">
                      <Building className="h-6 w-6 text-muted-foreground" />
                    </div>
                    <div>
                      <CardTitle className="text-lg font-semibold">
                        {company.name}
                      </CardTitle>
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        {company.id === userProfile?.activeCompanyId && (
                           <Badge
                            variant="default"
                            className="rounded-sm capitalize bg-green-100 text-green-800"
                          >
                            Activa
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>
                  <Button size="sm" onClick={() => handleSelectCompany(company.id)} disabled={isSelecting !== null || company.id === userProfile?.activeCompanyId}>
                    {isSelecting === company.id ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin"/>
                    ) : (
                      <Check className="mr-2 h-4 w-4" />
                    )}
                    Seleccionar
                  </Button>
                </CardHeader>
              </Card>
            ))
          ) : (
            <Card className="rounded-[5px]">
              <CardContent className="flex flex-col items-center justify-center gap-4 p-8 text-center">
                <Building className="h-12 w-12 text-muted-foreground" />
                <h3 className="text-xl font-semibold text-foreground">
                  No perteneces a ninguna empresa
                </h3>
                <p className="text-sm text-muted-foreground">
                  Crea tu primera empresa para empezar a gestionar tu
                  contabilidad.
                </p>
                <Button
                  onClick={() => setIsCreateDialogOpen(true)}
                  className="rounded-[3px]"
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Crear Primera Empresa
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      </main>
    </div>
  );
}
