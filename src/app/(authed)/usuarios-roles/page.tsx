'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Loader2,
  Lock,
  Mail,
  Search,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/auth-context';

type CompanyRole = 'owner' | 'admin' | 'accountant' | 'auxiliar_contable' | 'vendedor';
type MemberStatus = 'pending' | 'verified' | 'active' | 'revoked' | string;

type TeamMember = {
  id: string;
  name: string;
  email: string;
  avatar?: string;
  role: CompanyRole;
  status?: MemberStatus;
  emailVerified?: boolean;
  invitedAt?: string | null;
  verifiedAt?: string | null;
  joinedAt?: string | null;
  invitationLink?: string | null;
  verificationLink?: string | null;
  passwordResetLink?: string | null;
};

const ROLE_LABELS: Record<CompanyRole, string> = {
  owner: 'Propietario',
  admin: 'Administrador',
  accountant: 'Contador',
  auxiliar_contable: 'Auxiliar contable',
  vendedor: 'Vendedor',
};

const STATUS_LABELS: Record<string, string> = {
  pending: 'Invitación pendiente',
  verified: 'Correo verificado',
  active: 'Activo',
  revoked: 'Revocado',
};

const STATUS_CLASSES: Record<string, string> = {
  pending: 'border-amber-200 bg-amber-50 text-amber-700',
  verified: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  active: 'border-blue-200 bg-blue-50 text-blue-700',
  revoked: 'border-red-200 bg-red-50 text-red-700',
};

function formatDate(value?: string | null) {
  if (!value) return 'Sin fecha';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Sin fecha';
  return new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium' }).format(date);
}

function memberStatus(member: TeamMember) {
  if (member.role === 'owner') return 'active';
  if (member.emailVerified && member.status !== 'revoked') return member.status === 'active' ? 'active' : 'verified';
  return member.status || 'pending';
}

export default function UsuariosRolesPage() {
  const { toast } = useToast();
  const { user, userProfile } = useAuth();
  const companyId = userProfile?.activeCompanyId;

  const [companyName, setCompanyName] = useState('Empresa');
  const [currentUserRole, setCurrentUserRole] = useState<CompanyRole>('accountant');
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [seats, setSeats] = useState<{ plan: string; limit: number; used: number; available: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<CompanyRole>('accountant');
  const [savingInvite, setSavingInvite] = useState(false);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [memberFilter, setMemberFilter] = useState<'all' | 'collaborators' | 'pending'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [lastInviteLinks, setLastInviteLinks] = useState<{
    invitationLink?: string;
    verificationLink?: string;
    passwordResetLink?: string;
  } | null>(null);
  const [lastInviteEmail, setLastInviteEmail] = useState<{
    status: 'sent' | 'skipped' | 'error';
    message: string;
  } | null>(null);
  const [resendingMemberId, setResendingMemberId] = useState<string | null>(null);

  const canManageMembers = useMemo(
    () => currentUserRole === 'owner' || currentUserRole === 'admin',
    [currentUserRole]
  );

  const collaborators = useMemo(
    () => members.filter((member) => memberStatus(member) !== 'pending'),
    [members]
  );
  const pendingMembers = useMemo(
    () => members.filter((member) => memberStatus(member) === 'pending'),
    [members]
  );

  const filteredMembers = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return members.filter((member) => {
      const status = memberStatus(member);
      if (memberFilter === 'collaborators' && status === 'pending') return false;
      if (memberFilter === 'pending' && status !== 'pending') return false;
      if (!term) return true;
      return `${member.name} ${member.email} ${ROLE_LABELS[member.role]}`.toLowerCase().includes(term);
    });
  }, [memberFilter, members, searchTerm]);

  const getToken = useCallback(async () => {
    if (!user) throw new Error('Usuario no autenticado.');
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
        { headers: { Authorization: `Bearer ${token}` } }
      );

      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo cargar el equipo.');

      setCompanyName(result.company?.name || 'Empresa');
      setCurrentUserRole(result.currentUserRole || 'accountant');
      setMembers(Array.isArray(result.members) ? result.members : []);
      setSeats(result.seats ?? null);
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
    void loadMembers();
  }, [loadMembers]);

  const copyText = async (value?: string | null, label = 'enlace') => {
    if (!value) return;
    await navigator.clipboard.writeText(value);
    toast({ title: 'Copiado', description: `Se copió el ${label}.` });
  };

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
    setLastInviteLinks(null);
    setLastInviteEmail(null);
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
      if (!response.ok) throw new Error(result.error || 'No se pudo agregar el usuario.');

      setLastInviteLinks({
        invitationLink: result.invitationLink,
        verificationLink: result.verificationLink,
        passwordResetLink: result.passwordResetLink,
      });
      setLastInviteEmail(result.email ?? null);
      toast({
        title: 'Invitación creada',
        description: result.message,
        ...(result.email && result.email.status !== 'sent' ? { variant: 'warning' as const } : {}),
      });
      setInviteEmail('');
      setInviteRole('accountant');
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

  const handleResendInvite = async (member: TeamMember) => {
    if (!companyId) return;

    setResendingMemberId(member.id);
    try {
      const token = await getToken();
      const response = await fetch(`/api/company/users/${member.id}/reenviar`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ companyId }),
      });

      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo reenviar la invitación.');

      toast({
        title: result.email?.status === 'sent' ? 'Invitación reenviada' : 'Invitación regenerada',
        description: result.message,
        ...(result.email && result.email.status !== 'sent' ? { variant: 'warning' as const } : {}),
      });
      await loadMembers();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error al reenviar invitación',
        description: error.message || 'No se pudo reenviar la invitación.',
      });
    } finally {
      setResendingMemberId(null);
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
        body: JSON.stringify({ companyId, role: newRole }),
      });

      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo actualizar el rol.');

      toast({ title: 'Rol actualizado', description: result.message });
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

  const handleTransfer = async (member: TeamMember) => {
    if (!companyId) return;
    if (!window.confirm(`¿Transferir la propiedad de la empresa a ${member.name || member.email}? Tú quedarás como administrador.`)) return;
    setBusyMemberId(member.id);
    try {
      const token = await getToken();
      const response = await fetch('/api/company/transfer-ownership', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ companyId, newOwnerId: member.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo transferir la propiedad.');
      toast({ title: 'Propiedad transferida', description: result.message || 'El nuevo dueño ya puede administrar la empresa.' });
      await loadMembers();
    } catch (error: any) {
      toast({ variant: 'destructive', title: 'Error al transferir', description: error.message || 'No se pudo transferir la propiedad.' });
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
        { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }
      );

      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudo eliminar el usuario.');

      toast({ title: 'Usuario eliminado', description: result.message });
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
              Colaboradores y equipos
            </h1>
            <p className="text-sm text-muted-foreground">
              Gestiona acceso, invitaciones, roles y verificación de correo.
              {seats && (
                <span className={seats.available === 0 ? 'ml-2 font-medium text-amber-700' : 'ml-2'}>
                  · {seats.used} de {seats.limit} usuarios de tu plan
                  {seats.available === 0 ? ' (sin cupos: desactiva a alguien o sube de plan)' : ''}
                </span>
              )}
            </p>
          </div>
        </div>

        <Dialog open={inviteOpen} onOpenChange={(open) => {
          setInviteOpen(open);
          if (!open) {
            setLastInviteLinks(null);
            setLastInviteEmail(null);
          }
        }}>
          <DialogTrigger asChild>
            <Button className="rounded-[5px]" disabled={!canManageMembers || seats?.available === 0}>
              <UserPlus className="mr-2 h-4 w-4" />
              Agregar personas
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-xl">
            <DialogHeader>
              <DialogTitle>Invitar usuario a {companyName}</DialogTitle>
              <DialogDescription>
                ContabFlow crea o vincula el usuario en Firebase Auth y registra la invitación en Firestore.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="email">Correo electrónico</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="nombre@empresa.com"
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
                    <SelectItem value="auxiliar_contable">Auxiliar contable</SelectItem>
                    <SelectItem value="vendedor">Vendedor</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {lastInviteLinks && (
                <div className="space-y-3 rounded-md border bg-blue-50/60 p-4 text-sm">
                  {lastInviteEmail && (
                    <p className={lastInviteEmail.status === 'sent' ? 'font-medium text-emerald-800' : 'font-medium text-amber-800'}>
                      {lastInviteEmail.message}
                    </p>
                  )}
                  <p className="font-semibold text-blue-900">Enlaces de invitación (respaldo para copiar)</p>
                  <Button type="button" variant="outline" className="w-full justify-start" onClick={() => copyText(lastInviteLinks.verificationLink, 'enlace de verificación')}>
                    <Copy className="mr-2 h-4 w-4" />
                    Copiar verificación de correo
                  </Button>
                  <Button type="button" variant="outline" className="w-full justify-start" onClick={() => copyText(lastInviteLinks.passwordResetLink, 'enlace para crear clave')}>
                    <Copy className="mr-2 h-4 w-4" />
                    Copiar creación/restablecimiento de clave
                  </Button>
                  <p className="text-xs text-muted-foreground">
                    Cuando Firebase confirme el correo, el estado cambiará de pendiente a verificado al recargar esta pantalla.
                  </p>
                </div>
              )}
            </div>
            <DialogFooter>
              <Button onClick={handleInvite} disabled={savingInvite}>
                {savingInvite ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Generando invitación...
                  </>
                ) : (
                  'Generar invitación'
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        <div className="mx-auto max-w-6xl space-y-8">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-5">
              <div className="flex h-16 w-16 items-center justify-center rounded-md border bg-card">
                <Lock className="h-7 w-7 text-slate-600" />
              </div>
              <div>
                <p className="font-semibold">Empresa privada</p>
                <p className="text-muted-foreground">Solo usuarios autorizados pueden acceder a {companyName}.</p>
              </div>
            </div>
            <Button variant="outline" className="rounded-[5px]" disabled>
              Gestionar visibilidad
            </Button>
          </div>

          <Card className="rounded-md">
            <CardContent className="p-5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="font-semibold">Acceso directo</p>
                  <p className="mt-6 text-sm text-muted-foreground">
                    {members.length} entidad{members.length === 1 ? '' : 'es'} tiene acceso.{' '}
                    <button className="text-blue-600 underline" onClick={() => setMemberFilter('collaborators')}>
                      {collaborators.length} colaborador{collaborators.length === 1 ? '' : 'es'}
                    </button>
                    {' · '}
                    <button className="text-blue-600 underline" onClick={() => setMemberFilter('pending')}>
                      {pendingMembers.length} invitación{pendingMembers.length === 1 ? '' : 'es'}
                    </button>
                    .
                  </p>
                </div>
                <Users className="h-5 w-5 text-muted-foreground" />
              </div>
            </CardContent>
          </Card>

          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-semibold">Gestionar el acceso</h2>
              <Button className="rounded-[5px]" disabled={!canManageMembers} onClick={() => setInviteOpen(true)}>
                Agregar personas
              </Button>
            </div>

            <div className="overflow-hidden rounded-md border bg-card">
              <div className="flex flex-wrap items-center gap-3 border-b bg-slate-50 px-5 py-3">
                <Checkbox
                  checked={selectedIds.length > 0 && selectedIds.length === filteredMembers.length}
                  onCheckedChange={(checked) => setSelectedIds(checked ? filteredMembers.map((member) => member.id) : [])}
                />
                <span className="font-semibold">Seleccionar todo</span>
                <div className="ml-auto flex flex-wrap items-center gap-3">
                  <Select value={memberFilter} onValueChange={(value) => setMemberFilter(value as typeof memberFilter)}>
                    <SelectTrigger className="w-[150px] rounded-md">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">Todo</SelectItem>
                      <SelectItem value="collaborators">Colaboradores</SelectItem>
                      <SelectItem value="pending">Invitaciones pendientes</SelectItem>
                    </SelectContent>
                  </Select>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={searchTerm}
                      onChange={(event) => setSearchTerm(event.target.value)}
                      placeholder="Encuentra un colaborador"
                      className="w-[260px] pl-9"
                    />
                  </div>
                </div>
              </div>

              {loading ? (
                <div className="flex items-center justify-center gap-3 py-12 text-muted-foreground">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  Cargando miembros...
                </div>
              ) : filteredMembers.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  No hay usuarios para el filtro aplicado.
                </div>
              ) : (
                <div className="divide-y">
                  {filteredMembers.map((member) => {
                    const status = memberStatus(member);
                    const isBusy = busyMemberId === member.id;
                    return (
                      <div key={member.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                        <Checkbox
                          checked={selectedIds.includes(member.id)}
                          onCheckedChange={(checked) =>
                            setSelectedIds((current) =>
                              checked ? [...current, member.id] : current.filter((id) => id !== member.id)
                            )
                          }
                        />
                        <Avatar className="h-10 w-10">
                          <AvatarImage src={member.avatar} alt={member.name} />
                          <AvatarFallback>{member.name.charAt(0).toUpperCase()}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-[260px] flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold">{member.email}</p>
                            <Badge variant="outline" className={STATUS_CLASSES[status] || 'bg-slate-50'}>
                              {STATUS_LABELS[status] || status}
                            </Badge>
                          </div>
                          <p className="text-sm text-muted-foreground">
                            {status === 'pending'
                              ? 'Esperando respuesta'
                              : `Verificado ${formatDate(member.verifiedAt || member.joinedAt)}`}
                          </p>
                        </div>
                        <Select
                          value={member.role}
                          onValueChange={(value) => void handleRoleChange(member, value as CompanyRole)}
                          disabled={!canManageMembers || member.role === 'owner' || isBusy}
                        >
                          <SelectTrigger className="w-[170px]">
                            <SelectValue>{ROLE_LABELS[member.role]}</SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="owner" disabled>Propietario</SelectItem>
                            <SelectItem value="admin">Administrador</SelectItem>
                            <SelectItem value="accountant">Contador</SelectItem>
                            <SelectItem value="auxiliar_contable">Auxiliar contable</SelectItem>
                            <SelectItem value="vendedor">Vendedor</SelectItem>
                          </SelectContent>
                        </Select>
                        {status === 'pending' && canManageMembers && (
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={resendingMemberId === member.id}
                              onClick={() => void handleResendInvite(member)}
                            >
                              {resendingMemberId === member.id ? (
                                <>
                                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                  Reenviando...
                                </>
                              ) : (
                                <>
                                  <Mail className="mr-2 h-4 w-4" />
                                  Reenviar invitación
                                </>
                              )}
                            </Button>
                          </div>
                        )}
                        {member.emailVerified && <Check className="h-5 w-5 text-emerald-600" />}
                        {currentUserRole === 'owner' && member.role !== 'owner' && status === 'active' && (
                          <Button type="button" variant="outline" size="sm" disabled={isBusy} onClick={() => void handleTransfer(member)}>
                            Hacer propietario
                          </Button>
                        )}
                        {member.role !== 'owner' && canManageMembers && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-destructive"
                            disabled={isBusy}
                            onClick={() => void handleDelete(member)}
                          >
                            {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
