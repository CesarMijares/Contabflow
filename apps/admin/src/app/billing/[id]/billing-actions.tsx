"use client";
import { useState } from 'react';

export function BillingActions({ companyId, currentPlan }: { companyId: string; currentPlan: string }) {
  const [action, setAction] = useState('change_plan');
  const [plan, setPlan] = useState(currentPlan === 'trial' ? 'basic' : currentPlan);
  const [days, setDays] = useState(action === 'extend_trial' ? 7 : 30);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [loading, setLoading] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setMsg(''); setLoading(true);
    try {
      const r = await fetch(`/api/billing/${companyId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, plan, days, amount: Number(amount), reason }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'No se pudo aplicar.');
      setMsg(d.summary || 'Acción registrada.'); setReason('');
      setTimeout(() => window.location.reload(), 1600);
    } catch (x: any) { setErr(x.message); } finally { setLoading(false); }
  }
  return (
    <form className="card-wide" onSubmit={submit}>
      <h2>Acción de billing</h2>
      <p className="muted small">Ningún cambio de plan ni reembolso se guarda sin motivo. Todo queda en bitácora interna, en billing_audit_log y en la ficha de la empresa. El plan se aplica al dueño y a sus empresas, como en la app principal.</p>
      <div className="form-row">
        <label>Acción
          <select value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="change_plan">Cambiar plan</option>
            <option value="extend_trial">Extender prueba / vigencia (días)</option>
            <option value="courtesy">Cortesía sin cobro</option>
            <option value="refund">Registrar reembolso</option>
          </select></label>
        {(action === 'change_plan' || action === 'courtesy') ? <label>Plan
          <select value={plan} onChange={(e) => setPlan(e.target.value)}>
            {action === 'change_plan' ? <option value="trial">Prueba (trial)</option> : null}
            <option value="basic">Básico $19.99</option><option value="pro">Profesional $49.99</option><option value="enterprise">Empresarial $99.99</option>
          </select></label> : null}
        {(action === 'extend_trial' || action === 'courtesy') ? <label>Días (1–90)
          <input type="number" min={1} max={90} value={days} onChange={(e) => setDays(Number(e.target.value))} required /></label> : null}
        {action === 'refund' ? <label>Monto USD
          <input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required placeholder="19.99" /></label> : null}
      </div>
      {action === 'refund' ? <p className="muted small">El reembolso queda registrado como pendiente de pasarela: esta app no tiene claves de Stripe/DataFast, así que no se finge ejecutado. Ejecútalo en la pasarela o por transferencia y deja constancia en el motivo.</p> : null}
      <label>Motivo (obligatorio)
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} required minLength={8} rows={3}
          placeholder="Ej.: cliente pagó por transferencia, referencia 123; o cortesía por falla del SRI el 14 dic" /></label>
      {err ? <div className="error" role="alert">{err}</div> : null}
      {msg ? <div className="success" role="status">{msg}</div> : null}
      <div><button type="submit" disabled={loading}>{loading ? 'Aplicando…' : 'Aplicar con motivo'}</button></div>
    </form>
  );
}
