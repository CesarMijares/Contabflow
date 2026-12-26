"use client";
import { useState } from 'react';
import type { PasoSiembra } from '@/lib/ruta-demo';
import { DEMO_NOMBRE } from '@/lib/ruta-demo';

export function DemoForm({ empresaDemo }: { empresaDemo: { id: string; plan: string } | null }) {
  const [confirmacion, setConfirmacion] = useState('');
  const [pasos, setPasos] = useState<PasoSiembra[]>([]);
  const [resumen, setResumen] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState('');

  const confirmado = confirmacion.trim() === DEMO_NOMBRE;

  async function ejecutar(accion: 'sembrar' | 'reiniciar') {
    setErr(''); setResumen(''); setPasos([]); setLoading(accion);
    try {
      const r = await fetch('/api/ruta-demo', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion, confirmacion }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'No se pudo sembrar la demo.');
      setPasos(d.pasos ?? []);
      setResumen(d.ok
        ? `Demo lista en «${d.companyName}» (${d.fecha}). Abre ruta.iatalenthub.com, elige esa empresa y recorre Locales → Vender (platos del día) → Cobrar → Hoy.`
        : 'La siembra quedó incompleta; revisa el paso en rojo.');
    } catch (x: any) { setErr(x.message); } finally { setLoading(''); }
  }

  return (
    <form className="card-wide" onSubmit={(e) => e.preventDefault()}>
      <h2>Sembrar demo restaurante · reunión de enero</h2>
      <p className="muted small">
        Crea si no existe la empresa exacta «{DEMO_NOMBRE}» (o la reutiliza, sin duplicados)
        con menú de comida con fotos, clientes de ejemplo en locales del mercado (Salón sin Terraza, sin mesas), carga del
        día y 4 deudas vivas por $28,50 para Cobrar y el mapa. No toca empresas reales ni
        «Ruta Mayorista — PRUEBA», ni tu plan. Repetir la siembra no duplica ni infla deudas;
        «Reiniciar y sembrar» borra solo lo sembrado y restaura el stock, para dejarla limpia
        antes de la reunión. Queda en la bitácora interna.
        {empresaDemo
          ? ` La empresa demo ya existe (plan ${empresaDemo.plan || '—'}).`
          : ' La empresa demo todavía no existe: se crea al sembrar.'}
      </p>
      <div className="form-row">
        <label>Escribe el nombre exacto para confirmar
          <input value={confirmacion} onChange={(e) => setConfirmacion(e.target.value)}
            placeholder={DEMO_NOMBRE} autoComplete="off" /></label>
      </div>
      <div>
        <button type="button" disabled={Boolean(loading) || !confirmado}
          onClick={() => void ejecutar('sembrar')}>
          {loading === 'sembrar' ? 'Sembrando…' : 'Sembrar demo restaurante'}
        </button>{' '}
        <button type="button" disabled={Boolean(loading) || !confirmado}
          onClick={() => void ejecutar('reiniciar')}>
          {loading === 'reiniciar' ? 'Reiniciando…' : 'Reiniciar y sembrar'}
        </button>
        {pasos.length ? <> <a className="button-link" href="/ruta-api">Recargar panel</a></> : null}
      </div>
      {err ? <div className="error" role="alert">{err}</div> : null}
      {resumen ? <div className="success" role="status">{resumen}</div> : null}
      {pasos.length ? (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Resultado</th><th>Paso</th><th>HTTP</th><th>Detalle</th></tr></thead>
          <tbody>{pasos.map((p) => (
            <tr key={p.id}>
              <td><span className={`pill ${p.ok ? 'st-resolved' : 'prio-critical'}`}>{p.ok ? 'OK' : 'FAIL'}</span></td>
              <td><strong>{p.nombre}</strong></td>
              <td>{p.http ?? '—'}</td>
              <td>{p.detalle}</td>
            </tr>))}
          </tbody></table></div>
      ) : null}
    </form>
  );
}
