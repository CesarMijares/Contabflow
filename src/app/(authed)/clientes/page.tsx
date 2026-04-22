'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Search,
  Plus,
  MoreHorizontal,
  FilePenLine,
  Trash2,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { SidebarTrigger } from '@/components/ui/sidebar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context';
import { useCollection, useFirebase, useMemoFirebase } from '@/firebase';
import { collection, deleteDoc, doc, orderBy, query } from 'firebase/firestore';
import { useToast } from '@/hooks/use-toast';
import { createAuditRecordClient } from '@/lib/audit-client';

type Cliente = {
  id: string;
  nombre: string;
  ruc: string;
  email: string;
  telefono?: string;
  estado: 'Activo' | 'Inactivo';
  tipoId: 'ruc' | 'cedula' | 'pasaporte';
  direccion?: string;
};

export default function ClientesPage() {
  const [searchTerm, setSearchTerm] = useState('');
  const { userProfile, user } = useAuth();
  const { firestore } = useFirebase();
  const { toast } = useToast();

  const clientesQuery = useMemoFirebase(() => {
    if (!firestore || !userProfile?.activeCompanyId) return null;
    return query(
      collection(firestore, 'companies', userProfile.activeCompanyId, 'clientes'),
      orderBy('nombre')
    );
  }, [firestore, userProfile?.activeCompanyId]);

  const { data: clientes, isLoading } = useCollection<Cliente>(clientesQuery);

  const filteredClientes = useMemo(() => {
    const normalizedTerm = searchTerm.trim().toLowerCase();
    if (!normalizedTerm) {
      return clientes ?? [];
    }

    return (clientes ?? []).filter((cliente) =>
      [cliente.nombre, cliente.ruc, cliente.email, cliente.telefono ?? '']
        .join(' ')
        .toLowerCase()
        .includes(normalizedTerm)
    );
  }, [clientes, searchTerm]);

  const handleDelete = async (cliente: Cliente) => {
    if (!firestore || !userProfile?.activeCompanyId || !user) return;

    try {
      await deleteDoc(
        doc(firestore, 'companies', userProfile.activeCompanyId, 'clientes', cliente.id)
      );

      await createAuditRecordClient({
        firestore,
        companyId: userProfile.activeCompanyId,
        user,
        profile: userProfile,
        action: 'ELIMINAR',
        module: 'Clientes',
        description: `Eliminó el cliente ${cliente.nombre} (${cliente.ruc}).`,
      });

      toast({
        title: 'Cliente eliminado',
        description: `${cliente.nombre} fue eliminado correctamente.`,
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al eliminar',
        description: error.message || 'No se pudo eliminar el cliente.',
      });
    }
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Clientes
            </h1>
            <p className="text-sm text-muted-foreground">
              Gestiona tu cartera de clientes
            </p>
          </div>
        </div>
        <Button asChild className="rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90">
          <Link href="/clientes/nuevo">
            <Plus className="mr-2 h-4 w-4" />
            Nuevo Cliente
          </Link>
        </Button>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-4xl space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Listado de Clientes</CardTitle>
              <div className="mt-4">
                <div className="relative w-full">
                  <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder="Buscar por nombre, identificación, email o teléfono..."
                    className="w-full pl-10"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              ) : filteredClientes.length > 0 ? (
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Nombre</TableHead>
                        <TableHead>Identificación</TableHead>
                        <TableHead>Email</TableHead>
                        <TableHead>Teléfono</TableHead>
                        <TableHead>Estado</TableHead>
                        <TableHead className="w-[80px]">Acciones</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredClientes.map((cliente) => (
                        <TableRow key={cliente.id}>
                          <TableCell className="font-medium">{cliente.nombre}</TableCell>
                          <TableCell className="font-mono text-muted-foreground">
                            {cliente.ruc}
                          </TableCell>
                          <TableCell>{cliente.email}</TableCell>
                          <TableCell className="text-muted-foreground">
                            {cliente.telefono || 'Sin teléfono'}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={cliente.estado === 'Activo' ? 'default' : 'secondary'}
                              className={
                                cliente.estado === 'Activo'
                                  ? 'bg-green-100 text-green-800'
                                  : ''
                              }
                            >
                              {cliente.estado}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-center">
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon">
                                  <MoreHorizontal className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem asChild>
                                  <Link href={`/clientes/editar/${cliente.id}`}>
                                    <FilePenLine className="mr-2 h-4 w-4" />
                                    Editar
                                  </Link>
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  className="text-red-500"
                                  onClick={() => void handleDelete(cliente)}
                                >
                                  <Trash2 className="mr-2 h-4 w-4" />
                                  Eliminar
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-4 rounded-md border py-12 text-center">
                  <Users className="h-10 w-10 text-muted-foreground" />
                  <div>
                    <p className="font-medium text-foreground">No hay clientes registrados</p>
                    <p className="text-sm text-muted-foreground">
                      Crea tu primer cliente para empezar a facturar y registrar notas de crédito.
                    </p>
                  </div>
                  <Button asChild className="rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90">
                    <Link href="/clientes/nuevo">
                      <Plus className="mr-2 h-4 w-4" />
                      Nuevo Cliente
                    </Link>
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
