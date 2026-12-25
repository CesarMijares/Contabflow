'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Search,
  Plus,
  MoreHorizontal,
  FilePenLine,
  Trash2,
  Users,
  MapPin,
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
import { useUbicaciones } from '@/hooks/use-ubicaciones';
import { compararRecorrido, textoUbicacion, type Ubicacion } from '@/lib/ubicaciones';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';

type Cliente = {
  id: string;
  nombre: string;
  ruc: string;
  email: string;
  telefono?: string;
  estado: 'Activo' | 'Inactivo';
  tipoId: 'ruc' | 'cedula' | 'pasaporte';
  direccion?: string;
  ubicacion?: Ubicacion | null;
};

export default function ClientesPage() {
  const [searchTerm, setSearchTerm] = useState('');
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [asociacion, setAsociacion] = useState('todas');
  const { asociaciones } = useUbicaciones();
  const { userProfile, user } = useAuth();
  const { toast } = useToast();

  const loadClientes = useCallback(async () => {
    if (!userProfile?.activeCompanyId || !user) {
      setClientes([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/clientes/list?companyId=${encodeURIComponent(userProfile.activeCompanyId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudieron cargar los clientes.');
      }
      setClientes(result.clientes ?? []);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudieron cargar los clientes.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [toast, user, userProfile?.activeCompanyId]);

  useEffect(() => {
    void loadClientes();
  }, [loadClientes]);

  const filteredClientes = useMemo(() => {
    const normalizedTerm = searchTerm.trim().toLowerCase();
    const catalogo = asociaciones ?? [];
    const visibles = clientes.filter(
      (cliente) =>
        (asociacion === 'todas' || cliente.ubicacion?.asociacionId === asociacion) &&
        [cliente.nombre, cliente.ruc, cliente.email, cliente.telefono ?? '', textoUbicacion(cliente.ubicacion, catalogo)]
          .join(' ')
          .toLowerCase()
          .includes(normalizedTerm)
    );
    // Dentro de una asociación se listan como se recorren.
    return asociacion === 'todas' ? visibles : visibles.sort((a, b) => compararRecorrido(a.ubicacion, b.ubicacion, catalogo));
  }, [clientes, searchTerm, asociacion, asociaciones]);

  const handleDelete = async (cliente: Cliente) => {
    if (!userProfile?.activeCompanyId || !user) return;

    try {
      const token = await user.getIdToken();
      const response = await fetch(
        `/api/clientes/${cliente.id}?companyId=${encodeURIComponent(userProfile.activeCompanyId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo eliminar el cliente.');
      }

      setClientes((current) => current.filter((item) => item.id !== cliente.id));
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
      <header className="flex min-h-16 shrink-0 items-center justify-between gap-3 border-b bg-card px-4 py-2 sm:px-6">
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
        <div className="flex flex-wrap justify-end gap-2">
          <Button asChild variant="outline" className="rounded-[3px]">
            <Link href="/clientes/ubicaciones">
              <MapPin className="mr-2 h-4 w-4" />
              Ubicaciones
            </Link>
          </Button>
          <Button asChild className="rounded-[3px] bg-[#1e61f0] hover:bg-[#1e61f0]/90">
            <Link href="/clientes/nuevo">
              <Plus className="mr-2 h-4 w-4" />
              Nuevo Cliente
            </Link>
          </Button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-4xl space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Listado de Clientes</CardTitle>
              <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                <div className="relative w-full">
                  <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder="Buscar por nombre, identificación, email o teléfono..."
                    className="w-full pl-10"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                  />
                </div>
                {asociaciones?.length ? (
                  <Select value={asociacion} onValueChange={setAsociacion}>
                    <SelectTrigger className="sm:w-60" aria-label="Asociación">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="todas">Todas las asociaciones</SelectItem>
                      {asociaciones.map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.nombre}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : null}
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
                          <TableCell className="font-medium">
                            {cliente.nombre}
                            {cliente.ubicacion ? (
                              <span className="block text-xs font-normal text-muted-foreground">{textoUbicacion(cliente.ubicacion, asociaciones ?? [])}</span>
                            ) : null}
                          </TableCell>
                          <TableCell className="font-mono text-muted-foreground">
                            {cliente.ruc}
                          </TableCell>
                          <TableCell>{cliente.email || 'Sin correo'}</TableCell>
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
                    <p className="font-medium text-foreground">{clientes.length ? 'Ningún cliente coincide con la búsqueda' : 'No hay clientes registrados'}</p>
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
