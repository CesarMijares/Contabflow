'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export function ImpersonateForm({ companyId }: { companyId: string }) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function start() {
    setBusy(true); setErr('');
    try {
      const res = await fetch('/api/impersonacion', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ companyId, reason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo iniciar la vista de soporte.');
      router.push(data.redirect || `/empresas/${companyId}/ver-como-soporte`);
    } catch (e: any) {
      setErr(e?.message || 'No se pudo iniciar la vista de soporte.');
      setBusy(false);
    }
  }

  return (
    <div className="sri-actions">
      <input value={reason} onChange={(e) => setReason(e.target.value)}
        placeholder="Motivo obligatorio, ej. ticket SOP-0001: cliente no ve su factura"
        aria-label="Motivo para ver como soporte" />
      <div className="actions-row">
        <button type="button" disabled={busy || reason.trim().length < 8} onClick={start}>
          Ver como soporte (solo lectura, 30 min)
        </button>
      </div>
      {err ? <p className="error">{err}</p> : null}
    </div>
  );
}

export function ExitImpersonation({ companyId }: { companyId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function exit() {
    setBusy(true);
    await fetch('/api/impersonacion', { method: 'DELETE' }).catch(() => undefined);
    router.push(`/empresas/${companyId}`);
    router.refresh();
  }
  return <button type="button" className="secondary" disabled={busy} onClick={exit}>Salir de la vista de soporte</button>;
}
