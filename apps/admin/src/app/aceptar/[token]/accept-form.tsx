"use client";
import { useState } from 'react';
export function AcceptForm({ token }: { token: string }) {
  const [name, setName] = useState(''); const [email, setEmail] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [loading, setLoading] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setLoading(true);
    try {
      const r = await fetch(`/api/aceptar/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, accepted }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'No se pudo registrar.');
      setMsg(d.summary || 'Aceptación registrada.');
    } catch (x: any) { setErr(x.message); } finally { setLoading(false); }
  }
  if (msg) return <div className="success" role="status">{msg}</div>;
  return (
    <form onSubmit={submit}>
      <label>Tu nombre completo<input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" /></label>
      <label>Tu correo<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
      <label className="check"><input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} required />
        <span>He leído el documento y lo acepto en nombre de mi empresa. Entiendo que se registrarán mi nombre, correo, fecha, hora, dirección IP y la huella digital del texto aceptado.</span></label>
      {err ? <div className="error" role="alert">{err}</div> : null}
      <button type="submit" disabled={loading}>{loading ? 'Registrando…' : 'Aceptar documento'}</button>
    </form>
  );
}
