'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Copy, ShieldCheck, ShieldOff } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

type MfaStatus = { enabled: boolean; required: boolean; recoveryLeft: number; sessionHours: number };

/** Tarjeta de la página Seguridad: estado de la 2FA y nuevos códigos de recuperación. */
export function MfaCard() {
  const { user } = useAuth();
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const call = useCallback(
    async (method: 'GET' | 'POST', body?: Record<string, unknown>) => {
      if (!user) return null;
      const token = await user.getIdToken();
      const r = await fetch('/api/security/mfa', {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data?.error || 'No se pudo completar la operación.');
      return data;
    },
    [user]
  );

  useEffect(() => {
    call('GET').then(setStatus).catch((e) => setError(e.message));
  }, [call]);

  const regenerate = async () => {
    setBusy(true);
    setError(null);
    try {
      const data = await call('POST', { action: 'regenerate-codes', code });
      setCodes(data.recoveryCodes);
      setCode('');
      setStatus((s) => (s ? { ...s, recoveryLeft: data.recoveryCodes.length } : s));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="rounded-[5px]">
      <CardHeader className="flex-row items-center gap-3 space-y-0">
        {status?.enabled ? <ShieldCheck className="h-6 w-6 text-emerald-600" /> : <ShieldOff className="h-6 w-6 text-amber-600" />}
        <div>
          <CardTitle className="font-headline text-xl">Verificación en dos pasos</CardTitle>
          <CardDescription>
            {!status
              ? 'Cargando…'
              : status.enabled
                ? `Activa. El código se pide en cada dispositivo y cada ${status.sessionHours} horas. Te quedan ${status.recoveryLeft} códigos de recuperación.`
                : status.required
                  ? 'Obligatoria para dueños y administradores.'
                  : 'Opcional para tu rol. Recomendada.'}
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {status && !status.enabled && (
          <Button asChild>
            <Link href="/dos-pasos?next=/seguridad">Activar ahora</Link>
          </Button>
        )}
        {status?.enabled && !codes && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">Para generar nuevos códigos de recuperación escribe el código actual de tu app:</p>
              <Input
                className="w-40 text-center tracking-[0.3em]"
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              />
            </div>
            <Button variant="outline" disabled={busy || code.length !== 6} onClick={regenerate}>
              Generar nuevos códigos
            </Button>
          </div>
        )}
        {codes && (
          <div className="space-y-2">
            <p className="text-sm font-medium">Nuevos códigos (los anteriores ya no sirven). Guárdalos ahora:</p>
            <div className="grid grid-cols-2 gap-2 rounded-md border bg-muted p-3 font-mono text-sm sm:grid-cols-5">
              {codes.map((c) => (
                <span key={c}>{c}</span>
              ))}
            </div>
            <Button variant="outline" size="sm" onClick={() => navigator.clipboard.writeText(codes.join('\n'))}>
              <Copy className="mr-2 h-4 w-4" />Copiar
            </Button>
          </div>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
      </CardContent>
    </Card>
  );
}
