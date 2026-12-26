"use client";
import { useState } from 'react';
import { DEMO_NOMBRE } from '@/lib/ruta-demo';
import { DEMO_USUARIO_EMAIL } from '@/lib/ruta-demo-usuario';

export function DemoUsuarioForm({ empresaDemo }: { empresaDemo: { id: string; plan: string } | null }) {
  const [confirmacion, setConfirmacion] = useState('');
  const [credencial, setCredencial] = useState<{ email: string; contrasena: string; detalle: string } | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [copiado, setCopiado] = useState(false);

  const confirmado = confirmacion.trim() === DEMO_NOMBRE;

  async function ejecutar() {
    setErr(''); setCredencial(null); setCopiado(false); setLoading(true);
    try {
      const r = await fetch('/api/ruta-demo-usuario', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmacion }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'No se pudo crear el usuario demo.');
      setCredencial({ email: d.email, contrasena: d.contrasena, detalle: d.detalle });
    } catch (x: any) { setErr(x.message); } finally { setLoading(false); }
  }

  return (
    <form className="card-wide" onSubmit={(e) => e.preventDefault()}>
      <h2>Usuario demo limitado · reunión de enero</h2>
      <p className="muted small">
        Crea o restablece <strong>{DEMO_USUARIO_EMAIL}</strong> con correo verificado y membresía
        única en «{DEMO_NOMBRE}» como contador (mínimo privilegio): solo ve esa empresa en
        ruta.iatalenthub.com, no entra a este admin y no pide código de dos pasos. La contraseña
        se genera en el servidor y se muestra <strong>una sola vez</strong> aquí; restablecer genera
        otra, invalida la anterior y revoca las sesiones viejas. Si ese correo ya tuviera accesos
        fuera de la demo, se detiene sin tocar nada. Queda en la bitácora interna, sin la contraseña.
        {empresaDemo
          ? ' La empresa demo ya existe: puedes crear el usuario.'
          : ' La empresa demo todavía no existe: siembra primero la demo y luego crea el usuario.'}
      </p>
      <div className="form-row">
        <label>Escribe el nombre exacto para confirmar
          <input value={confirmacion} onChange={(e) => setConfirmacion(e.target.value)}
            placeholder={DEMO_NOMBRE} autoComplete="off" /></label>
      </div>
      <div>
        <button type="button" disabled={loading || !confirmado} onClick={() => void ejecutar()}>
          {loading ? 'Creando…' : 'Crear / restablecer usuario demo'}
        </button>
      </div>
      {err ? <div className="error" role="alert">{err}</div> : null}
      {credencial ? (
        <div className="success" role="status">
          <p>{credencial.detalle}</p>
          <p>Correo: <strong>{credencial.email}</strong></p>
          <p>Contraseña (guárdala ahora fuera del chat; no se volverá a mostrar):{' '}
            <strong className="mono">{credencial.contrasena}</strong>{' '}
            <button type="button" onClick={() => {
              void navigator.clipboard?.writeText(credencial.contrasena).then(() => setCopiado(true));
            }}>{copiado ? 'Copiada' : 'Copiar'}</button>{' '}
            <button type="button" onClick={() => setCredencial(null)}>Ocultar</button>
          </p>
          <p className="muted small">
            Entra a ruta.iatalenthub.com con ese correo y confirma que solo aparece «{DEMO_NOMBRE}».
          </p>
        </div>
      ) : null}
    </form>
  );
}
