"use client";
import { useState } from 'react';
import type { PasoPrueba } from '@/lib/ruta-probador';

type EmpresaPrueba = { id: string; name: string; plan: string };

export function ProbadorForm({ empresas }: { empresas: EmpresaPrueba[] }) {
  const [companyId, setCompanyId] = useState(empresas[0]?.id ?? '');
  const [confirmacion, setConfirmacion] = useState('');
  const [pasos, setPasos] = useState<PasoPrueba[]>([]);
  const [resumen, setResumen] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const empresa = empresas.find((e) => e.id === companyId);
  const confirmado = Boolean(empresa) && confirmacion.trim() === empresa!.name;

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setResumen(''); setPasos([]); setLoading(true);
    try {
      const r = await fetch('/api/ruta-probador', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, confirmacion }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'No se pudo ejecutar la prueba.');
      setPasos(d.pasos ?? []);
      const pass = (d.pasos ?? []).filter((p: PasoPrueba) => p.ok).length;
      setResumen(d.ok
        ? `Aceptación completa: ${pass}/${(d.pasos ?? []).length} pasos PASS en «${d.companyName}» (${d.fecha}). Recarga el panel para ver las operaciones.`
        : `${pass}/${(d.pasos ?? []).length} pasos PASS en «${d.companyName}» (${d.fecha}). Revisa el paso en rojo.`);
    } catch (x: any) { setErr(x.message); } finally { setLoading(false); }
  }

  return (
    <form className="card-wide" onSubmit={submit}>
      <h2>Probar API · aceptación Fase 1</h2>
      <p className="muted small">
        Ejecuta en el servidor, con tu propia sesión, el guion completo contra la API real:
        bootstrap, cliente con ubicación, carga, venta parcial, duplicado bloqueado, abono,
        transacción repetida, aislamiento, concurrencia y cierre. Solo sobre empresas cuyo
        nombre dice PRUEBA, con datos «PRUEBA» de $1–$2, y queda en la bitácora interna.
        El cierre va al final para incluir la concurrencia.
      </p>
      {empresas.length === 0 ? (
        <p className="muted">No hay empresas con «PRUEBA» en el nombre. Crea una en ContabFlow y déjala en plan Básico o superior.</p>
      ) : (<>
        <div className="form-row">
          <label>Empresa de prueba
            <select value={companyId} onChange={(e) => { setCompanyId(e.target.value); setConfirmacion(''); }}>
              {empresas.map((e) => (
                <option key={e.id} value={e.id}>{e.name} · plan {e.plan || '—'}</option>
              ))}
            </select></label>
          <label>Escribe el nombre exacto para confirmar
            <input value={confirmacion} onChange={(e) => setConfirmacion(e.target.value)}
              placeholder={empresa?.name} autoComplete="off" /></label>
        </div>
        <div>
          <button type="submit" disabled={loading || !confirmado}>
            {loading ? 'Ejecutando prueba…' : 'Ejecutar prueba de aceptación'}
          </button>
          {pasos.length ? <> <a className="button-link" href="/ruta-api">Recargar panel</a></> : null}
        </div>
      </>)}
      {err ? <div className="error" role="alert">{err}</div> : null}
      {resumen ? <div className="success" role="status">{resumen}</div> : null}
      {pasos.length ? (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Resultado</th><th>Paso</th><th>HTTP</th><th>Detalle</th></tr></thead>
          <tbody>{pasos.map((p) => (
            <tr key={p.id}>
              <td><span className={`pill ${p.ok ? 'st-resolved' : 'prio-critical'}`}>{p.ok ? 'PASS' : 'FAIL'}</span></td>
              <td><strong>{p.nombre}</strong></td>
              <td>{p.http ?? '—'}</td>
              <td>{p.detalle}</td>
            </tr>))}
          </tbody></table></div>
      ) : null}
    </form>
  );
}
