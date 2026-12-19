"use client";

import { useState } from 'react';

export function LogoutButton() {
  const [loading, setLoading] = useState(false);
  async function logout() {
    setLoading(true);
    await fetch('/api/session', { method: 'DELETE' }).catch(() => undefined);
    window.location.assign('/login');
  }
  return (
    <button className="secondary" type="button" onClick={logout} disabled={loading}>
      {loading ? 'Cerrando…' : 'Cerrar sesión'}
    </button>
  );
}
