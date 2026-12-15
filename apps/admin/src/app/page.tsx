import { AppShell } from './app-shell';
import { requireActor } from './require-actor';
import { panelCounts } from '@/lib/data';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const { actor } = await requireActor('panel:view');
  let counts = { openTickets: 0, unanswered: 0, companies: 0, trials: 0 };
  let error = '';
  try { counts = await panelCounts(); } catch { error = 'No se pudieron cargar los conteos en este momento.'; }
  return (
    <AppShell actor={actor} active="/" crumb="ContabFlow · Equipo / Panel general" title={`Hola, ${actor.email}`}>
      <p className="muted">Fase 1 activa: soporte y empresas desde la app interna, con rol, MFA y bitácora.</p>
      {error ? <div className="error" role="alert">{error}</div> : null}
      <section className="stats" aria-label="Conteos">
        <a className="stat stat-link" href="/soporte"><div className="k">Tickets abiertos</div><div className="v">{counts.openTickets}</div><p className="muted">{counts.unanswered} sin primera respuesta</p></a>
        <a className="stat stat-link" href="/empresas"><div className="k">Empresas</div><div className="v">{counts.companies}</div><p className="muted">{counts.trials} en prueba (trial)</p></a>
        <article className="stat"><div className="k">Verificación en dos pasos</div><div className="v">Exigida</div><p className="muted">Mismo TOTP de ContabFlow</p></article>
        <article className="stat"><div className="k">Sesión</div><div className="v">8 h</div><p className="muted">Cookie segura del servidor</p></article>
      </section>
      <h2 className="section-title">Módulos del equipo</h2>
      <section className="grid">
        <a className="module module-link" href="/soporte"><div className="head"><div className="icon">✉</div><div className="phase">Fase 1 · Activo</div></div><h2>Soporte</h2><p className="muted">Tickets con SLA, trazabilidad, respuesta al cliente y contexto de la empresa.</p></a>
        <a className="module module-link" href="/empresas"><div className="head"><div className="icon">▤</div><div className="phase">Fase 1 · Activo</div></div><h2>Empresas y clientes</h2><p className="muted">Buscador y ficha 360°: plan, usuarios, actividad y tickets.</p></a>
        <article className="module"><div className="head"><div className="icon">◈</div><div className="phase">Fase 2</div></div><h2>Billing</h2><p className="muted">Planes, cobros y reembolsos con motivo registrado. No disponible todavía.</p></article>
        <article className="module"><div className="head"><div className="icon">✓</div><div className="phase">Fase 3</div></div><h2>Operación SRI</h2><p className="muted">Rechazos, reintentos y certificados. No disponible todavía.</p></article>
      </section>
    </AppShell>
  );
}
