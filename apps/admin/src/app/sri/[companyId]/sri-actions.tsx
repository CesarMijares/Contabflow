'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export function SriActions({ companyId, collection, docId, canRetry }: {
  companyId: string; collection: string; docId: string; canRetry: boolean;
}) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function act(action: 'reintentar' | 'solicitar_revision') {
    setBusy(true); setMsg(''); setErr('');
    try {
      const res = await fetch(`/api/sri/${companyId}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, collection, docId, reason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo aplicar la acción.');
      setMsg(data.status === 'reintento_programado'
        ? 'Reintento adelantado en la cola del SRI: el proceso automático reenviará el mismo XML firmado.'
        : 'Solicitud de revisión registrada y empresa avisada. No se modificó el comprobante.');
      setReason('');
      router.refresh();
    } catch (e: any) {
      setErr(e?.message || 'No se pudo aplicar la acción.');
    } finally { setBusy(false); }
  }

  return (
    <div className="sri-actions">
      <input value={reason} onChange={(e) => setReason(e.target.value)}
        placeholder="Motivo obligatorio (mín. 8 caracteres)" aria-label="Motivo de la acción SRI" />
      <div className="actions-row">
        {canRetry ? <button type="button" disabled={busy || reason.trim().length < 8} onClick={() => act('reintentar')}>Reintentar envío</button> : null}
        <button type="button" className="secondary" disabled={busy || reason.trim().length < 8} onClick={() => act('solicitar_revision')}>Solicitar revisión</button>
      </div>
      {msg ? <p className="success">{msg}</p> : null}
      {err ? <p className="error">{err}</p> : null}
    </div>
  );
}
