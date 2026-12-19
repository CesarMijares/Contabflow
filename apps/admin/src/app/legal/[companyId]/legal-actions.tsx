"use client";
import { useState } from 'react';

type Doc = { id: string; title: string; kind: string; status: string };
export function LegalActions({ companyId, documents, ownerEmail, canManage }: {
  companyId: string; documents: Doc[]; ownerEmail: string; canManage: boolean;
}) {
  const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState(ownerEmail);
  const [name, setName] = useState(''); const [acceptEmail, setAcceptEmail] = useState(ownerEmail);
  const [channel, setChannel] = useState('correo');
  const [title, setTitle] = useState(''); const [body, setBody] = useState(''); const [reason, setReason] = useState('');
  const [voidReason, setVoidReason] = useState('');
  async function run(payload: Record<string, unknown>) {
    setErr(''); setMsg(''); setLoading(true);
    try {
      const r = await fetch(`/api/legal/${companyId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'No se pudo aplicar.');
      setMsg(d.summary || 'Registrado.');
      setTimeout(() => window.location.reload(), 1800);
    } catch (x: any) { setErr(x.message); } finally { setLoading(false); }
  }
  if (!canManage) return <div className="card-wide"><h2>Acciones</h2><p className="muted">Tu rol puede ver Legal, pero no gestionarlo (solo operaciones y superadmin).</p></div>;
  const pending = documents.filter((d) => d.status === 'draft' || d.status === 'sent');
  return (
    <div className="card-wide">
      <h2>Acciones legales</h2>
      {err ? <div className="error" role="alert">{err}</div> : null}
      {msg ? <div className="success" role="status">{msg}</div> : null}
      <div className="form-row">
        <div>
          <h3>Contrato</h3>
          <p className="muted small">Genera un borrador desde la plantilla vigente con plan, precio, vigencia y anexo LOPDP. El snapshot y su hash quedan guardados.</p>
          <button type="button" disabled={loading} onClick={() => run({ action: 'generate' })}>Generar contrato</button>
        </div>
        <label>Correo de destino para enviar
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="cliente@empresa.com" />
          <span className="muted small">Se envía enlace personal de aceptación (14 días, un solo uso) vía Resend.</span>
        </label>
      </div>
      {pending.map((d) => (
        <div key={d.id} className="legal-doc-actions">
          <strong>{d.kind === 'addendum' ? 'Adenda' : 'Contrato'}: {d.title}</strong>
          <span className="muted small"> estado {d.status}</span>
          <div className="actions-row">
            <button type="button" disabled={loading} onClick={() => run({ action: 'send', contractId: d.id, email })}>Enviar para aceptación</button>
            <a className="button-link" href={`/legal/contrato/${d.id}`}>Ver / imprimir</a>
          </div>
          <div className="form-row">
            <label>Quién aceptó (asistido)<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre completo" /></label>
            <label>Correo de quien aceptó<input type="email" value={acceptEmail} onChange={(e) => setAcceptEmail(e.target.value)} /></label>
            <label>Canal
              <select value={channel} onChange={(e) => setChannel(e.target.value)}>
                <option value="correo">Correo</option><option value="presencial">Presencial</option>
                <option value="WhatsApp">WhatsApp</option><option value="llamada">Llamada</option>
              </select></label>
          </div>
          <p className="muted small">La aceptación asistida es un registro interno del equipo: no finge IP del cliente. Para evidencia con IP real, usa el enlace de aceptación.</p>
          <button type="button" className="secondary" disabled={loading}
            onClick={() => run({ action: 'manual_accept', contractId: d.id, name, email: acceptEmail, channel })}>
            Registrar aceptación asistida</button>
          <div className="form-row">
            <label>Motivo de anulación<input value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="Ej.: datos de empresa incorrectos" /></label>
          </div>
          <button type="button" className="secondary" disabled={loading}
            onClick={() => run({ action: 'void', contractId: d.id, reason: voidReason })}>Anular documento</button>
        </div>
      ))}
      <form onSubmit={(e) => { e.preventDefault(); run({ action: 'addendum', title, body, reason }); }}>
        <h3>Nueva adenda</h3>
        <div className="form-row">
          <label>Asunto<input value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="Ej.: cambio a plan Profesional" /></label>
          <label>Motivo (obligatorio)<input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={8} placeholder="Ej.: upgrade acordado el 14 dic" /></label>
        </div>
        <label>Texto de la adenda
          <textarea value={body} onChange={(e) => setBody(e.target.value)} required rows={5}
            placeholder="Las partes acuerdan…" /></label>
        <div><button type="submit" disabled={loading}>Crear adenda en borrador</button></div>
      </form>
    </div>
  );
}
