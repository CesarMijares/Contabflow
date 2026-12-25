"use client";

import { FormEvent, useState } from 'react';
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { firebaseAuth } from '@/lib/firebase-client';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setLoading(true);
    const auth = firebaseAuth();
    try {
      const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
      const idToken = await credential.user.getIdToken();
      const response = await fetch('/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken, code: code.trim() }),
      });
      const data = (await response.json().catch(() => ({}))) as { message?: string };
      if (!response.ok) throw new Error(data.message || 'No se pudo iniciar sesión.');
      await signOut(auth).catch(() => undefined);
      window.location.assign('/');
    } catch (err) {
      await signOut(auth).catch(() => undefined);
      const code = (err as { code?: string })?.code || '';
      setError(
        code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found'
          ? 'Correo o contraseña incorrectos. Es la misma cuenta de ContabFlow; si no la recuerdas, restablécela con «¿La olvidaste?».'
          : err instanceof Error ? err.message : 'No se pudo iniciar sesión.',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="shell">
      <section className="login-brand" aria-hidden="true">
        <div className="brand">
          <div className="brand-mark">C</div>
          <div>
            <div className="brand-name">Contab<span>Flow</span></div>
            <div className="brand-sub">Contabilidad Automática</div>
          </div>
        </div>
        <div>
          <h2>La operación de ContabFlow, en una sola puerta interna.</h2>
          <p>Empresas, soporte, billing y SRI del equipo, separados de la app de clientes y con cada acción registrada.</p>
          <div className="login-points">
            <div><i>✓</i> Acceso solo con rol interno asignado</div>
            <div><i>✓</i> Verificación en dos pasos obligatoria</div>
            <div><i>✓</i> Bitácora de ingresos y cambios</div>
          </div>
        </div>
        <div className="login-foot">iatalenthub · Uso interno del equipo</div>
      </section>
      <section className="login-panel">
        <div className="card">
          <div className="brand" style={{ marginBottom: 20 }}>
            <div className="brand-mark">C</div>
            <div>
              <div className="brand-name">Contab<span>Flow</span></div>
              <div className="brand-sub">App interna · Equipo</div>
            </div>
          </div>
          <h1>Iniciar sesión</h1>
          <p className="muted">Acceso solo para cuentas internas autorizadas. Se exige correo verificado, rol interno y verificación en dos pasos.</p>
          <form onSubmit={onSubmit}>
            <label>
              Correo interno
              <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="persona@iatalenthub.com" />
            </label>
            <label>
              Contraseña
              <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            <label>
              Código de verificación en dos pasos
              <input inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456 o código de recuperación" />
            </label>
            {error ? <div className="error" role="alert">{error}</div> : null}
            <button type="submit" disabled={loading}>{loading ? 'Verificando…' : 'Entrar'}</button>
          </form>
          <p className="muted login-note">
            <a href="https://contabflow.vercel.app/forgot-password">¿La olvidaste?</a>
            {' · '}Si aún no activaste la verificación en dos pasos, hazlo primero en ContabFlow.
          </p>
        </div>
      </section>
    </main>
  );
}
