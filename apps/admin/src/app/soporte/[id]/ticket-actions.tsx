"use client";
import { useState } from 'react';
export function TicketActions({ id, status, priority, solution, internalNotes }: { id: string; status: string; priority: string; solution: string; internalNotes: string }) {
  const [msg, setMsg] = useState(''); const [st, setSt] = useState(status); const [pr, setPr] = useState(priority);
  const [sol, setSol] = useState(solution); const [notes, setNotes] = useState(internalNotes);
  const [busy, setBusy] = useState(false); const [result, setResult] = useState(''); const [error, setError] = useState('');
  async function submit() {
    setBusy(true); setError(''); setResult('');
    try {
      const res = await fetch(`/api/soporte/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: st, priority: pr, publicMessage: msg, solution: sol, internalNotes: notes }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar.');
      setResult(data.email?.status === 'sent' ? 'Guardado y correo enviado al cliente.' : data.email ? `Guardado. Correo no enviado: ${data.email.reason || data.email.status}` : 'Guardado.');
      setTimeout(() => window.location.reload(), 900);
    } catch (e) { setError(e instanceof Error ? e.message : 'Error.'); } finally { setBusy(false); }
  }
  return (
    <div className="card-wide">
      <h2>Responder y gestionar</h2>
      <label>Respuesta al cliente (le llega por correo y queda en la trazabilidad)
        <textarea rows={4} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Escribe la respuesta para el cliente…" /></label>
      <div className="form-row">
        <label>Estado<select value={st} onChange={(e) => setSt(e.target.value)}>
          <option value="open">Abierto</option><option value="in_progress">En revisión</option><option value="resolved">Resuelto</option><option value="closed">Cerrado</option></select></label>
        <label>Prioridad<select value={pr} onChange={(e) => setPr(e.target.value)}>
          <option value="low">Baja</option><option value="normal">Normal</option><option value="high">Alta</option><option value="critical">Crítica</option></select></label>
      </div>
      <label>Solución (obligatoria para resolver/cerrar)<textarea rows={2} value={sol} onChange={(e) => setSol(e.target.value)} /></label>
      <label>Notas internas (el cliente no las ve)<textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      {error ? <div className="error" role="alert">{error}</div> : null}
      {result ? <div className="success" role="status">{result}</div> : null}
      <button type="button" onClick={submit} disabled={busy}>{busy ? 'Guardando…' : 'Guardar / responder'}</button>
    </div>
  );
}
