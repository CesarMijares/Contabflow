'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Loader2, MoreHorizontal, ShieldCheck, Trash2, UserCog, UserPlus, Users } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/auth-context';

type CompanyRole = 'owner' | 'admin' | 'accountant';

type TeamMember = {
  id: string;
  name: string;
  email: string;
  avatar?: string;
  role: CompanyRole;
  joinedAt?: string | null;
};

const ROLE_LABELS: Record<CompanyRole, string> = {
  owner: 'Propietario',
  admin: 'Administrador',
  accountant: 'Contador',
};

export default function UsuariosRolesPage() {
  const { toast } = useToast();
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId;

  const [companyName, setCompanyName] = useState('Empresa');
  const [currentUserRole, setCurrentUserRole] = useState<CompanyRole>('accountant');
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<CompanyRole>('accountant');
  const [savingInvite, setSavingInvite] = useState(false);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);

  const canManageMembers = useMemo(
    () => currentUserRole === 'owner' || currentUserRole === 'admin',
    [currentUserRole]
  );
  const roleStats = useMemo(
    () => ({
      total: members.length,
      admins: members.filter((member) => member.role === 'owner' || member.role === 'admin').length,
      accountants: members.filter((member) => member.role === 'accountant').length,
    }),
    [members]
  );

  const getToken = useCallback(async () => {
    if (!user) {
      throw new Error('Usuario no autenticado.');
    }
    return user.getIdToken();
  }, [user]);

  const loadMembers = useCallback(async () => {
    if (!companyId || !user) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const token = await getToken();
      const response = await fetch(
        `/api/company/users?companyId=${encodeURIComponent(companyId)}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo cargar el equipo.');
      }

      setCompanyName(result.company?.name || 'Empresa');
      setCurrentUserRole(result.currentUserRole || 'accountant');
      setMembers(Array.isArray(result.members) ? result.members : []);
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error.message || 'No se pudo cargar el equipo.',
      });
    } finally {
      setLoading(false);
    }
  }, [companyId, getToken, toast, user]);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  const handleInvite = async () => {
    if (!companyId) return;
    if (!inviteEmail.trim()) {
      toast({
        variant: 'destructive',
        title: 'Correo requerido',
        description: 'Ingresa un correo electrónico para agregar a la empresa.',
      });
      return;
    }

    setSavingInvite(true);
    try {
      const token = await getToken();
      const response = await fetch('/api/company/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId,
          email: inviteEmail.trim().toLowerCase(),
          role: inviteRole,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo agregar el usuario.');
      }

      toast({
        title: 'Usuario agregado',
        description: result.message,
      });
      setInviteEmail('');
      setInviteRole('accountant');
      setInviteOpen(false);
      await loadMembers();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al agregar usuario',
        description: error.message || 'No se pudo agregar el usuario.',
      });
    } finally {
      setSavingInvite(false);
    }
  };

  const handleRoleChange = async (member: TeamMember, newRole: CompanyRole) => {
    if (!companyId || member.role === newRole) return;

    setBusyMemberId(member.id);
    try {
      const token = await getToken();
      const response = await fetch(`/api/company/users/${member.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          companyId,
          role: newRole,
        }),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo actualizar el rol.');
      }

      toast({
        title: 'Rol actualizado',
        description: result.message,
      });
      await loadMembers();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al actualizar rol',
        description: error.message || 'No se pudo actualizar el rol.',
      });
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleDelete = async (member: TeamMember) => {
    if (!companyId) return;

    setBusyMemberId(member.id);
    try {
      const token = await getToken();
      const response = await fetch(
        `/api/company/users/${member.id}?companyId=${encodeURIComponent(companyId)}`,
        {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'No se pudo eliminar el usuario.');
      }

      toast({
        title: 'Usuario eliminado',
        description: result.message,
      });
      await loadMembers();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al eliminar usuario',
        description: error.message || 'No se pudo eliminar el usuario.',
      });
    } finally {
      setBusyMemberId(null);
    }
  };

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex h-16 shrink-0 items-center justify-between border-b bg-card px-6">
        <div className="flex items-center gap-4">
          <SidebarTrigger className="md:hidden" />
          <div className="flex flex-col">
            <h1 className="font-headline text-2xl font-semibold text-foreground">
              Usuarios y Roles
            </h1>
            <p className="text-sm text-muted-foreground">
              Gestiona los miembros reales de la empresa y sus permisos.
            </p>
          </div>
        </div>

        <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
          <DialogTrigger asChild>
            <Button className="rounded-[3px]" disabled={!canManageMembers}>
              <UserPlus className="mr-2 h-4 w-4" />
              Agregar Usuario
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-[425px]">
            <DialogHeader>
              <DialogTitle>Agregar usuario existente</DialogTitle>
              <DialogDescription>
                El usuario debe existir previamente en Firestore para poder asociarlo a esta empresa.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="email">Correo electrónico</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="nombre@ejemplo.com"
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="role">Rol</Label>
                <Select value={inviteRole} onValueChange={(value) => setInviteRole(value as CompanyRole)}>
                  <SelectTrigger id="role">
                    <SelectValue placeholder="Seleccionar rol" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin">Administrador</SelectItem>
                    <SelectItem value="accountant">Contador</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button onClick={handleInvite} disabled={savingInvite}>
                {savingInvite ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Guardando...
                  </>
                ) : (
                  'Agregar a la empresa'
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-4xl space-y-6">
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardContent className="flex items-center justify-between p-5">
                <div>
                  <p className="text-sm text-muted-foreground">Miembros</p>
                  <p className="text-2xl font-bold">{roleStats.total}</p>
                </div>
                <Users className="h-7 w-7 text-primary" />
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center justify-between p-5">
                <div>
                  <p className="text-sm text-muted-foreground">Administracion</p>
                  <p className="text-2xl font-bold">{roleStats.admins}</p>
                </div>
                <ShieldCheck className="h-7 w-7 text-emerald-600" />
              </CardContent>
            </Card>
            <Card>
              <CardContent className="flex items-center justify-between p-5">
                <div>
                  <p className="text-sm text-muted-foreground">Contadores</p>
                  <p className="text-2xl font-bold">{roleStats.accountants}</p>
                </div>
                <UserCog className="h-7 w-7 text-blue-600" />
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Miembros del Equipo</CardTitle>
              <CardDescription>
                Un total de {members.length} miembros en {companyName}.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {loading ? (
                <div className="flex items-center justify-center gap-3 py-12 text-muted-foreground">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  Cargando miembros...
                </div>
              ) : (
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Usuario</TableHead>
                        <TableHead>Rol</TableHead>
                        <TableHead className="w-[80px] text-right">Acciones</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {members.map((member) => (
                        <TableRow key={member.id}>
                          <TableCell>
                            <div className="flex items-center gap-3">
                              <Avatar className="h-9 w-9">
                                <AvatarImage src={member.avatar} alt={member.name} />
                                <AvatarFallback>{member.name.charAt(0)}</AvatarFallback>
                              </Avatar>
                              <div>
                                <p className="font-medium">{member.name}</p>
                                <p className="text-sm text-muted-foreground">{member.email}</p>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <Select
                              value={member.role}
                              onValueChange={(value) => void handleRoleChange(member, value as CompanyRole)}
                              disabled={!canManageMembers || member.role === 'owner' || busyMemberId === member.id}
                            >
                              <SelectTrigger className="w-[180px]">
                                <SelectValue>{ROLE_LABELS[member.role]}</SelectValue>
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="owner" disabled>
                                  Propietario
                                </SelectItem>
                                <SelectItem value="admin">Administrador</SelectItem>
                                <SelectItem value="accountant">Contador</SelectItem>
                              </SelectContent>
                            </Select>
                          </TableCell>
                          <TableCell className="text-right">
                            {member.role !== 'owner' && canManageMembers && (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon" disabled={busyMemberId === member.id}>
                                    {busyMemberId === member.id ? (
                                      <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                      <MoreHorizontal className="h-4 w-4" />
                                    )}
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem
                                    className="text-destructive"
                                    onClick={() => void handleDelete(member)}
                                  >
                                    <Trash2 className="mr-2 h-4 w-4" />
                                    Eliminar
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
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
      </main>
    </div>
  );
}
