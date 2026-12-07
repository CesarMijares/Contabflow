'use client';

import * as Sentry from '@sentry/nextjs';
import { useEffect } from 'react';

/** Último recurso cuando falla el layout raíz: registra el error y muestra una salida. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="es">
      <body style={{ fontFamily: 'system-ui, sans-serif', padding: '3rem', textAlign: 'center' }}>
        <h1 style={{ fontSize: '1.5rem', marginBottom: '0.5rem' }}>Algo salió mal</h1>
        <p style={{ color: '#555', marginBottom: '1.5rem' }}>
          Ya registramos el error. Intenta de nuevo; si continúa, escríbenos a soporte.
          {error.digest ? ` Código: ${error.digest}.` : ''}
        </p>
        <button onClick={() => reset()} style={{ padding: '0.6rem 1.2rem', borderRadius: 8, border: '1px solid #ccc', cursor: 'pointer' }}>
          Intentar de nuevo
        </button>
      </body>
    </html>
  );
}
