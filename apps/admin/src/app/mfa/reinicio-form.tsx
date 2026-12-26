"use client";
import { useState } from 'react';

export function ReinicioMfaForm() {
  const [email, setEmail] = useState('');
  const [motivo, setMotivo] = useState('');
  const [confirmacion, setConfirmacion] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const confirmado = email.trim().length > 0
    && confirmacion.trim().toLowerCase() === email.trim().toLowerCase()
    && motivo.trim().length >= 10;

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setMensaje(''); setLoading(true);
    try {
      const r = await fetch('/api/mfa-reinicio', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, motivo, confirmacion }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'No se pudo reiniciar la verificación en dos pasos.');
      setMensaje(`${d.mensaje} Sesiones revocadas: ${d.sesionesRevocadas}.`);
      setConfirmacion('');
    } catch (x: any) { setErr(x.message); } finally { setLoading(false); }
  }

  return (
    <form className="card-wide" onSubmit={submit}>
      <h2>Reiniciar verificación en dos pasos de una cuenta</h2>
      <p className="muted small">
        Solo para cuando el código de 6 dígitos ya no puede funcionar (secreto cifrado con una
        clave de servidor anterior o teléfono perdido sin códigos de recuperación). Borra solo el
        segundo factor de esa cuenta y revoca sus sesiones: al entrar a ContabFlow se le pedirá
        activar de nuevo escaneando un QR nuevo y recibirá 10 códigos de recuperación nuevos.
        Los códigos viejos dejan de servir. Queda registrado en la bitácora con el motivo.
        Hazlo solo con la persona presente y lista para re-enrolar de inmediato.
      </p>
      <div className="form-row">
        <label>Correo exacto de la cuenta
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
        </label>
      </div>
      <div className="form-row">
        <label>Motivo (obligatorio, queda en la bitácora)
          <input type="text" value={motivo} onChange={(e) => setMotivo(e.target.value)}
            placeholder="Ej.: secreto TOTP cifrado con clave anterior, MFA_SECRET_UNREADABLE" />
        </label>
      </div>
      <div className="form-row">
        <label>Confirma escribiendo de nuevo el correo exacto
          <input type="email" value={confirmacion} onChange={(e) => setConfirmacion(e.target.value)} autoComplete="off" />
        </label>
      </div>
      {err ? <div className="error">{err}</div> : null}
      {mensaje ? <div className="success">{mensaje}</div> : null}
      <button type="submit" disabled={!confirmado || loading}>
        {loading ? 'Reiniciando…' : 'Reiniciar verificación en dos pasos'}
      </button>
    </form>
  );
}
