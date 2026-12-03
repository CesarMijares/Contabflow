'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Copy, Download, KeyRound, Loader2, LogOut, ShieldCheck, Smartphone } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import { safeNextPath } from '@/lib/safe-next';

type MfaStatus = {
  enabled: boolean;
  required: boolean;
  sessionVerified: boolean;
  recoveryLeft: number;
  sessionHours: number;
};

type Setup = { secret: string; otpauthUri: string; qrDataUrl: string };

/** Solo se permite volver a rutas internas (evita redirecciones abiertas). */
function safeNext(value: string | null) {
  const next = safeNextPath(value);
  return next && !next.startsWith('/dos-pasos') ? next : '/dashboard';
}

function DosPasos() {
  const { user, isLoading, logout } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const { toast } = useToast();

  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [useRecovery, setUseRecovery] = useState(false);

  const api = useCallback(
    async (method: 'GET' | 'POST', body?: Record<string, unknown>) => {
      if (!user) throw new Error('Inicia sesión primero.');
      const token = await user.getIdToken();
      const response = await fetch('/api/security/mfa', {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error || 'No se pudo completar la operación.');
      return data;
    },
    [user]
  );

  const load = useCallback(async () => {
    try {
      const data = (await api('GET')) as MfaStatus;
      setStatus(data);
      if (data.enabled && data.sessionVerified && !recoveryCodes) {
        router.replace(next);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }, [api, next, recoveryCodes, router]);

  useEffect(() => {
    if (isLoading) return;
    if (!user) {
      router.replace(`/login?next=${encodeURIComponent(`/dos-pasos?next=${next}`)}`);
      return;
    }
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isLoading]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const startSetup = () => run(async () => setSetup((await api('POST', { action: 'setup' })) as Setup));
  const enable = () =>
    run(async () => {
      const data = await api('POST', { action: 'enable', code });
      setRecoveryCodes(data.recoveryCodes);
      setCode('');
    });
  const verify = () =>
    run(async () => {
      const data = await api('POST', { action: 'verify', code });
      if (data.method === 'recovery') {
        toast({
          title: 'Código de recuperación usado',
          description: `Te quedan ${data.recoveryLeft}. Genera nuevos desde Seguridad si te quedan pocos.`,
        });
      }
      router.replace(next);
    });

  const codesText = recoveryCodes?.join('\n') ?? '';
  const download = () => {
    const blob = new Blob([`Códigos de recuperación de ContabFlow\nCada código sirve una sola vez.\n\n${codesText}\n`], {
      type: 'text/plain',
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'contabflow-codigos-recuperacion.txt';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (!status) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        {error ? <p className="text-sm text-red-600">{error}</p> : <Loader2 className="h-6 w-6 animate-spin text-slate-400" />}
      </div>
    );
  }

  return (
    <div className="flex h-full items-center justify-center overflow-y-auto p-6">
      <Card className="w-full max-w-md">
        {recoveryCodes ? (
          <>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><KeyRound className="h-5 w-5 text-blue-600" />Guarda tus códigos de recuperación</CardTitle>
              <CardDescription>
                Si pierdes el teléfono, cada código te deja entrar una vez. No los volverás a ver en esta pantalla.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-2 rounded-md border bg-slate-50 p-3 font-mono text-sm">
                {recoveryCodes.map((c) => (
                  <span key={c}>{c}</span>
                ))}
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => navigator.clipboard.writeText(codesText)}>
                  <Copy className="mr-2 h-4 w-4" />Copiar
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={download}>
                  <Download className="mr-2 h-4 w-4" />Descargar
                </Button>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={saved} onCheckedChange={(v) => setSaved(v === true)} />
                Ya guardé los códigos en un lugar seguro
              </label>
            </CardContent>
            <CardFooter>
              <Button className="w-full" disabled={!saved} onClick={() => router.replace(next)}>Continuar</Button>
            </CardFooter>
          </>
        ) : status.enabled ? (
          <>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-blue-600" />Verificación en dos pasos</CardTitle>
              <CardDescription>
                {useRecovery
                  ? 'Escribe uno de tus códigos de recuperación (formato XXXX-XXXX).'
                  : 'Abre tu app de autenticación y escribe el código de 6 dígitos de ContabFlow.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Label htmlFor="codigo">{useRecovery ? 'Código de recuperación' : 'Código'}</Label>
              <Input
                id="codigo"
                autoFocus
                autoComplete="one-time-code"
                inputMode={useRecovery ? 'text' : 'numeric'}
                maxLength={useRecovery ? 9 : 6}
                value={code}
                onChange={(e) => setCode(useRecovery ? e.target.value.toUpperCase() : e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => e.key === 'Enter' && code && !busy && verify()}
                className="text-center text-lg tracking-[0.4em]"
              />
              {error && <p className="text-sm text-red-600">{error}</p>}
              <button type="button" className="text-sm text-blue-600 hover:underline" onClick={() => { setUseRecovery(!useRecovery); setCode(''); setError(null); }}>
                {useRecovery ? 'Usar el código de la app' : 'Perdí el teléfono: usar un código de recuperación'}
              </button>
            </CardContent>
            <CardFooter className="flex flex-col gap-2">
              <Button className="w-full" disabled={busy || !code} onClick={verify}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Verificar
              </Button>
              <Button variant="ghost" className="w-full" onClick={() => logout()}><LogOut className="mr-2 h-4 w-4" />Cerrar sesión</Button>
            </CardFooter>
          </>
        ) : (
          <>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Smartphone className="h-5 w-5 text-blue-600" />Activa la verificación en dos pasos</CardTitle>
              <CardDescription>
                {status.required
                  ? 'Como dueño o administrador, ContabFlow te pide un código del teléfono además de la contraseña. Así nadie entra a tu contabilidad solo con tu clave.'
                  : 'Agrega un código del teléfono además de la contraseña.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {!setup ? (
                <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
                  <li>Instala Google Authenticator, Microsoft Authenticator o Authy en tu teléfono.</li>
                  <li>Genera el código QR y escanéalo con la app.</li>
                  <li>Escribe el código de 6 dígitos que muestra la app.</li>
                </ol>
              ) : (
                <>
                  <div className="flex justify-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={setup.qrDataUrl} alt="Código QR para la app de autenticación" width={200} height={200} className="rounded border" />
                  </div>
                  <p className="text-center text-xs text-slate-500">
                    ¿No puedes escanear? Clave manual:
                    <span className="mt-1 block break-all font-mono text-sm text-slate-800">{setup.secret.match(/.{1,4}/g)?.join(' ')}</span>
                  </p>
                  <Label htmlFor="codigo-nuevo">Código de 6 dígitos</Label>
                  <Input
                    id="codigo-nuevo"
                    autoFocus
                    autoComplete="one-time-code"
                    inputMode="numeric"
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                    onKeyDown={(e) => e.key === 'Enter' && code.length === 6 && !busy && enable()}
                    className="text-center text-lg tracking-[0.4em]"
                  />
                </>
              )}
              {error && <p className="text-sm text-red-600">{error}</p>}
            </CardContent>
            <CardFooter className="flex flex-col gap-2">
              {!setup ? (
                <Button className="w-full" disabled={busy} onClick={startSetup}>
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Generar código QR
                </Button>
              ) : (
                <Button className="w-full" disabled={busy || code.length !== 6} onClick={enable}>
                  {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Activar
                </Button>
              )}
              {!status.required && (
                <Button variant="ghost" className="w-full" onClick={() => router.replace(next)}>Ahora no</Button>
              )}
              <Button variant="ghost" className="w-full" onClick={() => logout()}><LogOut className="mr-2 h-4 w-4" />Cerrar sesión</Button>
            </CardFooter>
          </>
        )}
      </Card>
    </div>
  );
}

export default function DosPasosPage() {
  return (
    <Suspense fallback={null}>
      <DosPasos />
    </Suspense>
  );
}
