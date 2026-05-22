'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clipboard,
  ExternalLink,
  Info,
  Loader2,
  Monitor,
  Printer,
  RefreshCw,
  ShieldCheck,
  TerminalSquare,
  XCircle,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  getScannerDevices,
  getScannerHealth,
  LOCAL_SCANNER_AGENT_URL,
  type ScannerDevice,
  type ScannerHealth,
} from '@/lib/local-scanner-agent';

type DiagnosticStatus = 'idle' | 'running' | 'ok' | 'error';

type DiagnosticResult = {
  status: DiagnosticStatus;
  health: ScannerHealth | null;
  devices: ScannerDevice[];
  error: string | null;
  technicalError: string | null;
  checkedAt: string | null;
  origin: string;
};

const initialDiagnostic: DiagnosticResult = {
  status: 'idle',
  health: null,
  devices: [],
  error: null,
  technicalError: null,
  checkedAt: null,
  origin: '',
};

const STORAGE_KEY = 'contabflow.scanner.lastDiagnostic';

function formatDateTime(value: string | null) {
  if (!value) return 'Sin prueba registrada';
  return new Intl.DateTimeFormat('es-EC', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function StatusBadge({ status }: { status: DiagnosticStatus }) {
  if (status === 'running') {
    return (
      <Badge className="border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-50">
        Probando
      </Badge>
    );
  }
  if (status === 'ok') {
    return (
      <Badge className="border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-50">
        Activo
      </Badge>
    );
  }
  if (status === 'error') {
    return (
      <Badge className="border-red-200 bg-red-50 text-red-700 hover:bg-red-50">
        No disponible
      </Badge>
    );
  }
  return <Badge variant="outline">Sin probar</Badge>;
}

export default function ScannerDiagnosticoPage() {
  const [diagnostic, setDiagnostic] = useState<DiagnosticResult>(initialDiagnostic);

  const scannerPrincipal = useMemo(
    () => diagnostic.devices.find((device) => device.isDefault) ?? diagnostic.devices[0] ?? null,
    [diagnostic.devices]
  );

  const corsOk = diagnostic.status === 'ok';
  const hasScanner = diagnostic.devices.length > 0;

  const runDiagnostic = useCallback(async () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    setDiagnostic((current) => ({
      ...current,
      status: 'running',
      error: null,
      technicalError: null,
      origin,
    }));

    try {
      const health = await getScannerHealth();
      const devices = await getScannerDevices();
      const result = {
        status: 'ok',
        health,
        devices,
        error: null,
        technicalError: null,
        checkedAt: new Date().toISOString(),
        origin,
      } satisfies DiagnosticResult;
      setDiagnostic(result);
      window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(result));
    } catch (error: any) {
      const result = {
        status: 'error',
        health: null,
        devices: [],
        error: error?.message || 'No se pudo conectar con el agente local.',
        technicalError: error?.stack || error?.name || String(error),
        checkedAt: new Date().toISOString(),
        origin,
      } satisfies DiagnosticResult;
      setDiagnostic(result);
      window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(result));
    }
  }, []);

  useEffect(() => {
    try {
      const stored = window.localStorage?.getItem(STORAGE_KEY);
      if (stored) {
        setDiagnostic((current) => ({ ...current, ...JSON.parse(stored) }));
      }
    } catch {
      // Si el navegador bloquea storage, el diagnostico en vivo sigue funcionando.
    }
    void runDiagnostic();
  }, [runDiagnostic]);

  const copyOrigin = async () => {
    if (!diagnostic.origin || typeof navigator === 'undefined') return;
    await navigator.clipboard?.writeText(diagnostic.origin);
  };

  const openHealth = () => {
    window.open(`${LOCAL_SCANNER_AGENT_URL}/health`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-col gap-3 border-b border-border pb-5 md:flex-row md:items-start md:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-blue-700">Diagnóstico local</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-950">Scanner Local</h1>
          <p className="mt-2 max-w-3xl text-muted-foreground">
            Verifica si este navegador puede comunicarse con el agente instalado en Windows y si hay un scanner disponible para compras y facturación.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={openHealth}>
            <ExternalLink className="h-4 w-4" />
            Abrir /health
          </Button>
          <Button onClick={() => void runDiagnostic()} disabled={diagnostic.status === 'running'}>
            {diagnostic.status === 'running' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Probar conexión
          </Button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="space-y-1">
            <CardTitle className="flex items-center justify-between text-lg">
              Agente
              <StatusBadge status={diagnostic.status} />
            </CardTitle>
            <CardDescription>Servicio local en {LOCAL_SCANNER_AGENT_URL}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center gap-3 rounded-md bg-blue-50 p-3 text-blue-900">
              <Monitor className="h-5 w-5" />
              <div>
                <p className="font-semibold">{diagnostic.health?.platform || 'Windows local'}</p>
                <p className="text-blue-700">Versión {diagnostic.health?.version || 'sin leer'}</p>
              </div>
            </div>
            <p className="text-muted-foreground">Ultima prueba: {formatDateTime(diagnostic.checkedAt)}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="space-y-1">
            <CardTitle className="flex items-center justify-between text-lg">
              Scanner detectado
              {hasScanner ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              ) : (
                <XCircle className="h-5 w-5 text-muted-foreground" />
              )}
            </CardTitle>
            <CardDescription>Dispositivos WIA disponibles</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center gap-3 rounded-md border border-blue-100 bg-white p-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-md bg-blue-50 text-blue-700">
                <Printer className="h-7 w-7" />
              </div>
              <div>
                <p className="font-semibold text-slate-950">{scannerPrincipal?.name || 'Sin scanner detectado'}</p>
                <p className="text-muted-foreground">
                  {hasScanner ? `${diagnostic.devices.length} dispositivo(s) disponibles` : 'Instala o enciende el scanner'}
                </p>
              </div>
            </div>
            <p className="text-muted-foreground">
              Proveedor: {diagnostic.health?.scannerProvider || 'wia'} - WIA:{' '}
              {diagnostic.health?.wiaAvailable === false ? 'no disponible' : 'disponible'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="space-y-1">
            <CardTitle className="flex items-center justify-between text-lg">
              CORS del navegador
              {corsOk ? (
                <ShieldCheck className="h-5 w-5 text-emerald-600" />
              ) : (
                <Info className="h-5 w-5 text-amber-600" />
              )}
            </CardTitle>
            <CardDescription>Origen actual contra 127.0.0.1</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="rounded-md bg-slate-50 p-3 font-mono text-xs text-slate-700">
              {diagnostic.origin || 'Origen no disponible'}
            </div>
            <Button variant="outline" size="sm" onClick={() => void copyOrigin()} disabled={!diagnostic.origin}>
              <Clipboard className="h-4 w-4" />
              Copiar origen
            </Button>
            <p className={corsOk ? 'text-emerald-700' : 'text-muted-foreground'}>
              {corsOk
                ? 'CORS válido para este origen. El navegador puede usar el agente local.'
                : 'Cuando uses Vercel, este mismo test confirma si el dominio fue permitido.'}
            </p>
          </CardContent>
        </Card>
      </div>

      {diagnostic.status === 'error' && (
        <Alert variant="destructive">
          <XCircle className="h-4 w-4" />
          <AlertTitle>Scanner local no disponible</AlertTitle>
          <AlertDescription>
            {diagnostic.error}. Verifica que el agente esté instalado, que Windows lo tenga iniciado y que el origen actual esté dentro de los orígenes permitidos.
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <TerminalSquare className="h-5 w-5 text-blue-700" />
            Última prueba técnica
          </CardTitle>
          <CardDescription>
            Datos útiles para soporte cuando el scanner no responde o CORS rechaza la conexión.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm md:grid-cols-2">
          <div className="rounded-md border bg-slate-50 p-3">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Fecha</p>
            <p className="mt-1 font-medium">{formatDateTime(diagnostic.checkedAt)}</p>
          </div>
          <div className="rounded-md border bg-slate-50 p-3">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Resultado</p>
            <p className="mt-1 font-medium">
              {diagnostic.status === 'ok'
                ? 'Agente activo, scanner leído y CORS válido.'
                : diagnostic.status === 'error'
                  ? 'Falló la conexión con el agente local.'
                  : 'Aún no hay prueba completa.'}
            </p>
          </div>
          <div className="rounded-md border bg-slate-50 p-3">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Origen probado</p>
            <p className="mt-1 break-all font-mono text-xs">{diagnostic.origin || 'No disponible'}</p>
          </div>
          <div className="rounded-md border bg-slate-50 p-3">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Endpoint local</p>
            <p className="mt-1 break-all font-mono text-xs">{LOCAL_SCANNER_AGENT_URL}</p>
          </div>
          {(diagnostic.error || diagnostic.technicalError) && (
            <div className="rounded-md border border-red-100 bg-red-50 p-3 md:col-span-2">
              <p className="text-xs font-semibold uppercase text-red-700">Error técnico</p>
              <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs text-red-900">
                {diagnostic.technicalError || diagnostic.error}
              </pre>
            </div>
          )}
        </CardContent>
      </Card>

      <Alert className="border-amber-200 bg-amber-50 text-amber-950">
        <Info className="h-4 w-4" />
        <AlertTitle>Pendiente para producción</AlertTitle>
        <AlertDescription>
          Falta definir el dominio real de ContabFlow y configurar `CONTABFLOW_ALLOWED_ORIGINS` o `scanner-agent.settings.json` con ese dominio. Vercel no llama al scanner desde el servidor; la comunicación ocurre desde el navegador del cliente hacia `127.0.0.1`.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle>Checklist operativo</CardTitle>
          <CardDescription>Pasos que debe cumplir el equipo del cliente antes de escanear documentos reales.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 text-sm md:grid-cols-2">
            {[
              'Scanner instalado en Windows y visible para WIA.',
              'Agente ContabFlow iniciado en http://127.0.0.1:4567.',
              'Origen actual autorizado por CORS.',
              'Prueba de escaneo realizada desde Compras o Facturación.',
            ].map((item) => (
              <div key={item} className="flex items-start gap-2 rounded-md border bg-white p-3">
                <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-600" />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
