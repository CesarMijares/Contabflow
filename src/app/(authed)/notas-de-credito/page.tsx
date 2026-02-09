'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  FileMinus,
  Plus,
  Search,
  Filter,
  MoreVertical,
  Eye,
  Edit,
  Trash2,
  FileText,
  AlertCircle,
} from 'lucide-react';
import { collection, query, where, getDocs, deleteDoc, doc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { useToast } from '@/hooks/use-toast';
import { Skeleton } from '@/components/ui/skeleton';

interface NotaCredito {
  id: string;
  numero: string;
  fecha: Date;
  clienteNombre: string;
  concepto: string;
  total: number;
  estado: 'borrador' | 'emitida' | 'anulada';
}

export default function NotasCreditoPage() {
  const router = useRouter();
  const { userProfile } = useAuth();
  const { toast } = useToast();
  const [notas, setNotas] = useState<NotaCredito[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterEstado, setFilterEstado] = useState<string>('todos');

  useEffect(() => {
    if (userProfile?.activeCompanyId) {
      loadNotas();
    }
  }, [userProfile]);

  const loadNotas = async () => {
    if (!userProfile?.activeCompanyId) return;
    
    try {
      setLoading(true);
      const q = query(
        collection(db, 'notasCredito'),
        where('companyId', '==', userProfile.activeCompanyId)
      );
      
      const snapshot = await getDocs(q);
      const notasData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data(),
        fecha: doc.data().fecha?.toDate() || new Date(),
      })) as NotaCredito[];
      
      // Ordenar por fecha descendente
      notasData.sort((a, b) => b.fecha.getTime() - a.fecha.getTime());
      
      setNotas(notasData);
    } catch (error) {
      console.error('Error cargando notas de crédito:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No se pudieron cargar las notas de crédito',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('¿Está seguro de eliminar esta nota de crédito?')) return;
    
    try {
      await deleteDoc(doc(db, 'notasCredito', id));
      toast({
        title: 'Éxito',
        description: 'Nota de crédito eliminada correctamente',
      });
      loadNotas();
    } catch (error) {
      console.error('Error eliminando nota:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No se pudo eliminar la nota de crédito',
      });
    }
  };

  const getEstadoBadge = (estado: string) => {
    const variants = {
      borrador: 'bg-gray-100 text-gray-700',
      emitida: 'bg-green-100 text-green-700',
      anulada: 'bg-red-100 text-red-700',
    };
    
    const labels = {
      borrador: 'Borrador',
      emitida: 'Emitida',
      anulada: 'Anulada',
    };
    
    return (
      <Badge className={variants[estado as keyof typeof variants] || ''}>
        {labels[estado as keyof typeof labels] || estado}
      </Badge>
    );
  };

  const filteredNotas = notas.filter(nota => {
    const matchesSearch = 
      nota.numero.toLowerCase().includes(searchTerm.toLowerCase()) ||
      nota.clienteNombre.toLowerCase().includes(searchTerm.toLowerCase()) ||
      nota.concepto.toLowerCase().includes(searchTerm.toLowerCase());
    
    const matchesEstado = filterEstado === 'todos' || nota.estado === filterEstado;
    
    return matchesSearch && matchesEstado;
  });

  // Estadísticas
  const stats = {
    total: notas.length,
    emitidas: notas.filter(n => n.estado === 'emitida').length,
    borradores: notas.filter(n => n.estado === 'borrador').length,
    totalMonto: notas
      .filter(n => n.estado === 'emitida')
      .reduce((sum, n) => sum + n.total, 0),
  };

  if (!userProfile?.activeCompanyId) {
    return (
      <div className="flex h-full items-center justify-center">
        <Card className="w-96">
          <CardHeader>
            <AlertCircle className="h-12 w-12 text-yellow-500 mx-auto mb-4" />
            <CardTitle className="text-center">No hay empresa activa</CardTitle>
            <CardDescription className="text-center">
              Selecciona una empresa para gestionar notas de crédito
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-3xl font-bold flex items-center gap-2">
            <FileMinus className="h-8 w-8 text-primary" />
            Notas de Crédito
          </h1>
          <p className="text-muted-foreground mt-1">
            Gestiona las notas de crédito y devoluciones
          </p>
        </div>
        <Button
          onClick={() => router.push('/notas-credito/nueva')}
          className="bg-gradient-to-r from-blue-600 to-blue-700"
        >
          <Plus className="mr-2 h-4 w-4" />
          Nueva Nota de Crédito
        </Button>
      </div>

      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Total Notas</CardTitle>
            <FileText className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.total}</div>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Emitidas</CardTitle>
            <FileMinus className="h-4 w-4 text-green-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">{stats.emitidas}</div>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Borradores</CardTitle>
            <FileText className="h-4 w-4 text-gray-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-gray-600">{stats.borradores}</div>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Monto Total</CardTitle>
            <FileMinus className="h-4 w-4 text-blue-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-blue-600">
              ${stats.totalMonto.toFixed(2)}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col gap-4 md:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Buscar por número, cliente o concepto..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9"
              />
            </div>
            
            <div className="flex gap-2">
              <Button
                variant={filterEstado === 'todos' ? 'default' : 'outline'}
                onClick={() => setFilterEstado('todos')}
              >
                Todos
              </Button>
              <Button
                variant={filterEstado === 'emitida' ? 'default' : 'outline'}
                onClick={() => setFilterEstado('emitida')}
              >
                Emitidas
              </Button>
              <Button
                variant={filterEstado === 'borrador' ? 'default' : 'outline'}
                onClick={() => setFilterEstado('borrador')}
              >
                Borradores
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Table */}
      <Card>
        <CardContent className="pt-6">
          {loading ? (
            <div className="space-y-4">
              {[...Array(5)].map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : filteredNotas.length === 0 ? (
            <div className="text-center py-12">
              <FileMinus className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
              <h3 className="text-lg font-semibold mb-2">No hay notas de crédito</h3>
              <p className="text-muted-foreground mb-4">
                Comienza creando tu primera nota de crédito
              </p>
              <Button onClick={() => router.push('/notas-credito/nueva')}>
                <Plus className="mr-2 h-4 w-4" />
                Nueva Nota de Crédito
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Número</TableHead>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Concepto</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredNotas.map((nota) => (
                    <TableRow key={nota.id}>
                      <TableCell className="font-medium">{nota.numero}</TableCell>
                      <TableCell>
                        {format(nota.fecha, 'dd/MM/yyyy', { locale: es })}
                      </TableCell>
                      <TableCell>{nota.clienteNombre}</TableCell>
                      <TableCell className="max-w-xs truncate">{nota.concepto}</TableCell>
                      <TableCell className="text-right font-semibold">
                        ${nota.total.toFixed(2)}
                      </TableCell>
                      <TableCell>{getEstadoBadge(nota.estado)}</TableCell>
                      <TableCell className="text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon">
                              <MoreVertical className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onClick={() => router.push(`/notas-credito/${nota.id}`)}
                            >
                              <Eye className="mr-2 h-4 w-4" />
                              Ver Detalle
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => router.push(`/notas-credito/editar/${nota.id}`)}
                            >
                              <Edit className="mr-2 h-4 w-4" />
                              Editar
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => handleDelete(nota.id)}
                              className="text-red-600"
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
          )}
        </CardContent>
      </Card>
    </div>
  );
}