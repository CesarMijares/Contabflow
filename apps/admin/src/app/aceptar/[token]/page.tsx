import { getByToken } from '@/lib/legal-data';
import { AcceptForm } from './accept-form';

export const dynamic = 'force-dynamic';
/** Página pública de aceptación: solo el documento del token, nada más. */
export default async function AcceptPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await getByToken(token).catch(() => null);
  return (
    <main className="shell-public">
      <div className="brand"><div className="brand-mark">C</div><div>
        <div className="brand-name">Contab<span>Flow</span></div>
        <div className="brand-sub">Contabilidad Automática</div>
      </div></div>
      {!found ? <div className="card-wide"><h1>Enlace no válido</h1>
        <p className="muted">Este enlace de aceptación no existe o ya no está vigente. Escribe a soporte@iatalenthub.com para pedir uno nuevo.</p></div>
      : found.state !== 'ok' ? <div className="card-wide"><h1>{found.state === 'used' ? 'Documento ya aceptado' : 'Enlace vencido'}</h1>
        <p className="muted">{found.state === 'used'
          ? 'Este documento ya fue aceptado; no hace falta hacer nada más.'
          : 'Este enlace venció. Escribe a soporte@iatalenthub.com para pedir uno nuevo.'}</p></div>
      : <>
        <h1>{found.doc.title}</h1>
        <p className="muted">Documento para <strong>{found.doc.companyName}</strong>. Léelo completo y acepta al final. Huella digital del texto: <span className="mono">{found.doc.hash.slice(0, 16)}…</span></p>
        <article className="contract-sheet"><pre className="contract-text">{found.doc.text}</pre></article>
        <div className="card-wide"><h2>Aceptación</h2><AcceptForm token={token} /></div>
      </>}
      <p className="muted small">iatalenthub · Por seguridad, nunca te pediremos tu contraseña ni la clave de tu firma electrónica.</p>
    </main>
  );
}
