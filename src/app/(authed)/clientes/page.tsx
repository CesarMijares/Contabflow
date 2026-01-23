'use client';

import {
  Search,
  ChevronDown,
  Plus,
  MoreHorizontal,
  FilePenLine,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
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
import Link from 'next/link';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

// Mock data - replace with Firebase data later
const clientes = [
  {
    id: 'cli_1',
    nombre: 'Tech Solutions Inc.',
    ruc: '0991234567001',
    email: 'contact@techsolutions.com',
    telefono: '042555123',
    estado: 'Activo',
  },
  {
    id: 'cli_2',
    nombre: 'Innovate Corp.',
    ruc: '0998765432001',
    email: 'info@innovatecorp.com',
    telefono: '042555456',
    estado: 'Activo',
  },
  {
    id: 'cli_3',
    nombre: 'Global Services Ltd.',
    ruc: '0991122334001',
    email: 'support@globalservices.com',
    telefono: '042555789',
    estado: 'Inactivo',
  },
];

export default function ClientesPage() {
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
        <Button asChild className="bg-[#1e61f0] hover:bg-[#1e61f0]/90 rounded-[3px]">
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
              <div className="mt-4 flex flex-col items-center gap-4 md:flex-row">
                <div className="relative w-full flex-grow">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                  <Input
                    placeholder="Buscar por nombre, RUC o email..."
                    className="w-full pl-10"
                  />
                </div>
                <div className="relative w-full md:max-w-xs">
                  <Button
                    variant="outline"
                    className="w-full justify-between text-muted-foreground"
                  >
                    Filtrar por estado
                    <ChevronDown className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nombre</TableHead>
                      <TableHead>RUC</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Teléfono</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead className="w-[80px]">Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {clientes.map((cliente) => (
                      <TableRow key={cliente.id}>
                        <TableCell className="font-medium">
                          {cliente.nombre}
                        </TableCell>
                        <TableCell className="font-mono text-muted-foreground">{cliente.ruc}</TableCell>
                        <TableCell>{cliente.email}</TableCell>
                        <TableCell className="text-muted-foreground">{cliente.telefono}</TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              cliente.estado === 'Activo'
                                ? 'default'
                                : 'secondary'
                            }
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
                              <DropdownMenuItem className="text-red-500">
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
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
