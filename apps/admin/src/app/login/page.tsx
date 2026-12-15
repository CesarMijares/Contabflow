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
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="shell">
      <section className="card">
        <div className="brand">ContabFlow · Equipo</div>
        <h1>App interna</h1>
        <p className="muted">
          Acceso solo para cuentas internas autorizadas. Se exige correo verificado, rol interno y
          verificación en dos pasos.
        </p>
        <form onSubmit={onSubmit}>
          <label>
            Correo interno
            <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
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
        <p className="muted">Si aún no activaste la verificación en dos pasos, hazlo primero en ContabFlow.</p>
      </section>
    </main>
  );
}
