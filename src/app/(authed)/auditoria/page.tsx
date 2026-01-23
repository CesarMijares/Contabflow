'use client';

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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Search, ChevronDown } from 'lucide-react';
import { Input } from '@/components/ui/input';

const auditLog = [
  {
    id: 'log_1',
    userName: 'John Doe',
    userAvatar: 'https://avatar.vercel.sh/john.doe@example.com.png',
    action: 'CREAR',
    module: 'Asiento Contable',
    description: 'Creó el asiento AS-2026-001 por venta de mercadería.',
    timestamp: '2026-01-11 15:30:00',
  },
  {
    id: 'log_2',
    userName: 'Jane Smith',
    userAvatar: 'https://avatar.vercel.sh/jane.smith@example.com.png',
    action: 'EDITAR',
    module: 'Cliente',
    description: "Actualizó la dirección del cliente 'Tech Solutions Inc.'",
    timestamp: '2026-01-11 11:15:23',
  },
  {
    id: 'log_3',
    userName: 'John Doe',
    userAvatar: 'https://avatar.vercel.sh/john.doe@example.com.png',
    action: 'ELIMINAR',
    module: 'Factura',
    description: 'Anuló la factura F-001-001-000000120.',
    timestamp: '2026-01-10 09:05:10',
  },
  {
    id: 'log_4',
    userName: 'Mike Johnson',
    userAvatar: 'https://avatar.vercel.sh/mike.johnson@example.com.png',
    action: 'LEER',
    module: 'Reporte',
    description: 'Generó el reporte de Balance General para Diciembre 2025.',
    timestamp: '2026-01-09 16:45:00',
  },
];

const getActionBadgeColor = (action: string) => {
  switch (action) {
    case 'CREAR':
      return 'bg-green-100 text-green-800';
    case 'EDITAR':
      return 'bg-yellow-100 text-yellow-800';
    case 'ELIMINAR':
      return 'bg-red-100 text-red-800';
    case 'LEER':
      return 'bg-blue-100 text-blue-800';
    default:
      return 'bg-gray-100 text-gray-800';
  }
};

export default function AuditoriaPage() {
  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Auditoría del Sistema
            </h1>
            <p className="text-sm text-muted-foreground">
              Registro detallado de todas las acciones de los usuarios.
            </p>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-4xl space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Registro de Actividad</CardTitle>
              <CardDescription>
                Historial de eventos ocurridos en el sistema.
              </CardDescription>
               <div className="mt-4 flex flex-col items-center gap-4 md:flex-row">
                <div className="relative w-full flex-grow">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                  <Input
                    placeholder="Buscar por usuario, acción o descripción..."
                    className="w-full pl-10"
                  />
                </div>
                <div className="relative w-full md:max-w-xs">
                  <Button
                    variant="outline"
                    className="w-full justify-between text-muted-foreground"
                  >
                    Filtrar por fecha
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
                      <TableHead>Usuario</TableHead>
                      <TableHead>Acción</TableHead>
                      <TableHead>Módulo</TableHead>
                      <TableHead>Descripción</TableHead>
                      <TableHead>Fecha y Hora</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {auditLog.map((log) => (
                      <TableRow key={log.id}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <Avatar className="h-9 w-9">
                              <AvatarImage
                                src={log.userAvatar}
                                alt={log.userName}
                              />
                              <AvatarFallback>
                                {log.userName.charAt(0)}
                              </AvatarFallback>
                            </Avatar>
                            <div>
                              <p className="font-medium">{log.userName}</p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                           <Badge className={getActionBadgeColor(log.action)}>{log.action}</Badge>
                        </TableCell>
                        <TableCell className="font-medium">{log.module}</TableCell>
                        <TableCell className="text-muted-foreground">{log.description}</TableCell>
                        <TableCell className="font-mono text-xs">{log.timestamp}</TableCell>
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
