import { redirect } from 'next/navigation';
import { getCurrentActor } from '@/lib/session';
import { LogoutButton } from './logout-button';

export const dynamic = 'force-dynamic';

const MODULES = [
  ['Panel general', 'Fase 2', '▦', 'Empresas activas, trials, MRR, cobros fallidos y alertas.'],
  ['Empresas y clientes', 'Fase 1', '▤', 'Buscador y ficha 360° de cada empresa.'],
  ['Soporte', 'Fase 1', '✉', 'Tickets con contexto del cliente, fuera de la app de clientes.'],
  ['Billing', 'Fase 2', '◈', 'Planes, cobros, reembolsos y extensiones con motivo registrado.'],
  ['Operación SRI', 'Fase 3', '✓', 'Comprobantes rechazados, reintentos y certificados por vencer.'],
  ['Auditoría', 'Fase 4', '☰', 'Bitácora interna consultable y alertas.'],
] as const;

export default async function HomePage() {
  let actor = null;
  try {
    actor = await getCurrentActor();
  } catch {
    actor = null;
  }
  if (!actor) redirect('/login');

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">C</div>
          <div>
            <div className="brand-name">Contab<span>Flow</span></div>
            <div className="brand-sub">App interna · Equipo</div>
          </div>
        </div>
        <nav className="nav" aria-label="Módulos internos">
          <div className="nav-label">General</div>
          <a className="active" href="/">▦ Panel general</a>
          <div className="nav-label">Operación</div>
          {MODULES.slice(1).map(([title, phase, icon]) => (
            <span key={title} aria-disabled="true">{icon} {title}<span className="soon">{phase}</span></span>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="user-chip">
            <div className="avatar">{actor.email.slice(0, 1).toUpperCase()}</div>
            <div>
              <div className="who">{actor.email}</div>
              <div className="role">{actor.role}</div>
            </div>
          </div>
          <LogoutButton />
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <div>
            <div className="crumb">ContabFlow · Equipo / Panel general</div>
            <h1>Hola, {actor.email}</h1>
          </div>
          <span className="badge">Rol: {actor.role}</span>
        </header>
        <main className="page">
          <p className="muted">Fase 0 lista: acceso interno separado, con rol, MFA y bitácora. Todavía no se muestran datos de clientes.</p>
          <section className="stats" aria-label="Estado de la plataforma interna">
            <article className="stat"><div className="k">Acceso interno</div><div className="v">Activo</div><p className="muted">Dominio y correo autorizados</p></article>
            <article className="stat"><div className="k">Verificación en dos pasos</div><div className="v">Exigida</div><p className="muted">Mismo TOTP de ContabFlow</p></article>
            <article className="stat"><div className="k">Bitácora</div><div className="v">Registrando</div><p className="muted">Ingresos y accesos denegados</p></article>
            <article className="stat"><div className="k">Sesión</div><div className="v">8 h</div><p className="muted">Cookie segura del servidor</p></article>
          </section>
          <h2 className="section-title">Módulos del equipo</h2>
          <section className="grid" aria-label="Módulos futuros">
            {MODULES.map(([title, phase, icon, description]) => (
              <article className="module" key={title}>
                <div className="head"><div className="icon">{icon}</div><div className="phase">{phase}</div></div>
                <h2>{title}</h2>
                <p className="muted">{description}</p>
                <p className="muted">No disponible todavía.</p>
              </article>
            ))}
          </section>
        </main>
      </div>
    </div>
  );
}
