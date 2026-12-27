'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Copy, Download } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { Aviso, BOTON, BOTON_BORDE, CAMPO, ENLACE, ETIQUETA_CAMPO, Encabezado, Girando } from '@/components/auth/auth-ui';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import { safeNextPath } from '@/lib/safe-next';

const CAMPO_CODIGO = `${CAMPO} text-center font-mono text-2xl tracking-[0.35em] md:text-2xl`;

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
  const [trustDevice, setTrustDevice] = useState(false);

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
      const data = await api('POST', { action: 'verify', code, trustDevice });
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

  const salir = (
    <button type="button" className={`${ENLACE} min-h-11 w-fit`} onClick={() => logout()}>
      Cerrar sesión
    </button>
  );

  if (!status) {
    return error ? (
      <div className="flex w-full flex-col gap-4">
        <Aviso tono="error">{error}</Aviso>
        {salir}
      </div>
    ) : (
      <div role="status" aria-label="Cargando" className="text-[#526077]">
        <Girando />
      </div>
    );
  }

  if (recoveryCodes) {
    return (
      <div className="flex w-full flex-col gap-4">
        <Encabezado titulo="Guarda tus códigos">
          Si pierdes el teléfono, cada código te deja entrar una vez. No los volverás a ver.
        </Encabezado>
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border-[1.5px] border-[#D5DCE6] p-4 font-mono">
          {recoveryCodes.map((c) => (
            <span key={c}>{c}</span>
          ))}
        </div>
        <div className="flex gap-3">
          <button type="button" className={BOTON_BORDE} onClick={() => navigator.clipboard.writeText(codesText)}>
            <Copy className="h-4 w-4" aria-hidden="true" />
            Copiar
          </button>
          <button type="button" className={BOTON_BORDE} onClick={download}>
            <Download className="h-4 w-4" aria-hidden="true" />
            Descargar
          </button>
        </div>
        <label className="flex min-h-11 items-center gap-3">
          <Checkbox checked={saved} onCheckedChange={(v) => setSaved(v === true)} />
          Ya guardé los códigos en un lugar seguro
        </label>
        <button type="button" className={BOTON} disabled={!saved} onClick={() => router.replace(next)}>
          Continuar
        </button>
      </div>
    );
  }

  if (status.enabled) {
    return (
      <form
        className="flex w-full flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (code && !busy) void verify();
        }}
      >
        <Encabezado titulo="Escribe tu código">
          {useRecovery ? 'Usa uno de tus códigos de recuperación (XXXX-XXXX).' : 'Abre tu app de autenticación y copia los 6 dígitos de ContabFlow.'}
        </Encabezado>
        {error && <Aviso tono="error">{error}</Aviso>}
        <div className="flex flex-col gap-2">
          <Label htmlFor="codigo" className={ETIQUETA_CAMPO}>
            {useRecovery ? 'Código de recuperación' : 'Código'}
          </Label>
          <Input
            id="codigo"
            autoFocus
            autoComplete="one-time-code"
            inputMode={useRecovery ? 'text' : 'numeric'}
            maxLength={useRecovery ? 9 : 6}
            value={code}
            onChange={(e) => setCode(useRecovery ? e.target.value.toUpperCase() : e.target.value.replace(/\D/g, ''))}
            className={CAMPO_CODIGO}
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={trustDevice}
            onChange={(e) => setTrustDevice(e.target.checked)}
          />
          Confiar en este dispositivo por 30 días
        </label>
        <button type="submit" className={BOTON} disabled={busy || !code}>
          {busy && <Girando />}Verificar
        </button>
        <button
          type="button"
          className={`${ENLACE} min-h-11 w-fit text-left`}
          onClick={() => {
            setUseRecovery(!useRecovery);
            setCode('');
            setError(null);
          }}
        >
          {useRecovery ? 'Usar el código de la app' : 'Perdí el teléfono: usar un código de recuperación'}
        </button>
        {salir}
      </form>
    );
  }

  return (
    <form
      className="flex w-full flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy && setup && code.length === 6) void enable();
      }}
    >
      <Encabezado titulo="Protege tu cuenta con tu teléfono">
        {status.required
          ? 'Como dueño o administrador, además de la contraseña escribes un código del teléfono. Así nadie entra a tu contabilidad solo con tu clave.'
          : 'Agrega un código del teléfono además de la contraseña.'}
      </Encabezado>
      {!setup ? (
        <ol className="list-decimal space-y-2 pl-5 text-[#526077]">
          <li>Instala Google Authenticator, Microsoft Authenticator o Authy en tu teléfono.</li>
          <li>Genera el código QR y escanéalo con la app.</li>
          <li>Escribe el código de 6 dígitos que muestra la app.</li>
        </ol>
      ) : (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={setup.qrDataUrl} alt="Código QR para la app de autenticación" width={200} height={200} className="rounded-lg border-[1.5px] border-[#D5DCE6]" />
          <p className="text-sm text-[#526077]">
            ¿No puedes escanear? Escribe esta clave en la app:
            <span className="mt-1 block break-all font-mono text-base text-[#0A1B33]">{setup.secret.match(/.{1,4}/g)?.join(' ')}</span>
          </p>
          <div className="flex flex-col gap-2">
            <Label htmlFor="codigo-nuevo" className={ETIQUETA_CAMPO}>
              Código de 6 dígitos
            </Label>
            <Input
              id="codigo-nuevo"
              autoFocus
              autoComplete="one-time-code"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              className={CAMPO_CODIGO}
            />
          </div>
        </>
      )}
      {error && <Aviso tono="error">{error}</Aviso>}
      {!setup ? (
        <button key="qr" type="button" className={BOTON} disabled={busy} onClick={startSetup}>
          {busy && <Girando />}Generar código QR
        </button>
      ) : (
        <button key="activar" type="submit" className={BOTON} disabled={busy || code.length !== 6}>
          {busy && <Girando />}Activar
        </button>
      )}
      {!status.required && (
        <button type="button" className={BOTON_BORDE} onClick={() => router.replace(next)}>
          Ahora no
        </button>
      )}
      {salir}
    </form>
  );
}

export default function DosPasosPage() {
  return (
    <Suspense fallback={null}>
      <DosPasos />
    </Suspense>
  );
}
