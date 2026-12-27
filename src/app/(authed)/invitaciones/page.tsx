'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

type Invitacion = {
  companyId: string;
  empresa: string;
  role: string;
  venceAt: string | null;
  vencida: boolean;
};

const ROLES: Record<string, string> = {
  admin: 'Administrador',
  accountant: 'Contador',
  auxiliar_contable: 'Auxiliar contable',
  vendedor: 'Vendedor',
};

export default function InvitacionesPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [invitaciones, setInvitaciones] = useState<Invitacion[]>([]);
  const [cargando, setCargando] = useState(true);
  const [mensaje, setMensaje] = useState('');

  const cargar = useCallback(async () => {
    if (!user) return;
    const token = await user.getIdToken();
    const response = await fetch('/api/company/invitations', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await response.json().catch(() => null);
    setInvitaciones(Array.isArray(data?.invitaciones) ? data.invitaciones : []);
    setCargando(false);
  }, [user]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const responder = async (companyId: string, action: 'accept' | 'reject') => {
    if (!user) return;
    const token = await user.getIdToken();
    const response = await fetch('/api/company/invitations', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyId, action }),
    });
    const data = await response.json().catch(() => null);
    setMensaje(data?.message || data?.error || 'Listo.');
    await cargar();
    if (action === 'accept' && response.ok) router.replace('/dashboard');
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-bold">Invitaciones</h1>
      <p className="text-sm text-muted-foreground">
        Empresas que te invitaron. No tienes acceso ni ocupas cupo hasta aceptar; la invitación
        vence a los 7 días.
      </p>
      {mensaje && <p className="text-sm">{mensaje}</p>}
      {cargando ? (
        <p className="text-sm">Cargando…</p>
      ) : invitaciones.length === 0 ? (
        <Card>
          <CardContent className="py-6 text-sm">No tienes invitaciones pendientes.</CardContent>
        </Card>
      ) : (
        invitaciones.map((inv) => (
          <Card key={inv.companyId}>
            <CardHeader>
              <CardTitle>{inv.empresa}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3">
              <span className="text-sm">
                Rol: {ROLES[inv.role] || inv.role}
                {inv.vencida ? ' · vencida, pide que te la reenvíen' : ''}
              </span>
              <div className="ml-auto flex gap-2">
                <Button variant="outline" onClick={() => void responder(inv.companyId, 'reject')}>
                  Rechazar
                </Button>
                <Button disabled={inv.vencida} onClick={() => void responder(inv.companyId, 'accept')}>
                  Aceptar
                </Button>
              </div>
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
