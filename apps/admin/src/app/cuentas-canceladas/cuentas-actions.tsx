'use client';

import { useState } from 'react';

type Preview = {
  totalDocs: number;
  blobs: number | null;
  blobsError: string;
  supportTickets: number;
  usersToDelete: number;
  usersToKeep: number;
};

/** Vista previa + borrado confirmado (motivo + RUC), como el panel viejo. */
export function CuentasActions({ companyId, nombre, ruc, canManage }: {
  companyId: string; nombre: string; ruc: string; canManage: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [reason, setReason] = useState('');
  const [confirmacion, setConfirmacion] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  async function loadPreview() {
    setOpen(true); setErr(''); setMsg('');
    try {
      const res = await fetch(`/api/cuentas-canceladas?companyId=${encodeURIComponent(companyId)}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'No se pudo cargar la vista previa.');
      setPreview(body.preview);
    } catch (e: any) { setErr(e.message); }
  }

  async function borrar() {
    setBusy(true); setErr(''); setMsg('');
    try {
      const res = await fetch('/api/cuentas-canceladas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, reason, confirmacion }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'No se pudo borrar la cuenta.');
      setMsg(`Cuenta borrada: ${body.result.docs} documentos, ${body.result.blobs} archivos, ${body.result.usersDeleted} accesos. Recarga la página.`);
      setPreview(null);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }

  if (!open) return <button type="button" onClick={loadPreview}>Revisar borrado</button>;
  return (
    <div className="cuentas-actions">
      {err ? <div className="error" role="alert">{err}</div> : null}
      {msg ? <div className="success" role="status">{msg}</div> : null}
      {preview ? <>
        <p className="small"><strong>Esto se borra para siempre</strong> en {nombre || companyId}:</p>
        <ul className="small">
          <li>Documentos de la empresa: {preview.totalDocs} (asientos, facturas, compras, configuración…)</li>
          <li>Archivos (imágenes y PDF): {preview.blobs === null ? `no se pudieron contar — ${preview.blobsError}` : preview.blobs}</li>
          <li>Tickets de soporte: {preview.supportTickets}</li>
          <li>Accesos que se borran (sin otra empresa): {preview.usersToDelete}</li>
          <li>Accesos que se conservan (están en otra empresa): {preview.usersToKeep}</li>
        </ul>
        {canManage ? <>
          <label className="small">Motivo del borrado (obligatorio)
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Plazo vencido, sin exportación…" /></label>
          <label className="small">Escribe el RUC{ruc ? '' : ' (sin RUC: el id de la empresa)'} para confirmar
            <input value={confirmacion} onChange={(e) => setConfirmacion(e.target.value)} placeholder={ruc || companyId} /></label>
          <div className="actions-row">
            <button type="button" disabled={busy || reason.trim().length < 8 || !confirmacion.trim()} onClick={borrar}>
              {busy ? 'Borrando…' : 'Borrar para siempre'}
            </button>
            <button type="button" disabled={busy} onClick={() => setOpen(false)}>Cancelar</button>
          </div>
        </> : <p className="muted small">Tu rol puede ver, pero no borrar (cuentas:manage: operaciones y superadmin).</p>}
      </> : !err && !msg ? <p className="muted small">Cargando vista previa…</p> : null}
    </div>
  );
}
