import { redirect } from 'next/navigation';
import { getCurrentActor } from '@/lib/session';
import { LogoutButton } from './logout-button';

export const dynamic = 'force-dynamic';

const MODULES = [
  ['Panel general', 'Fase 2', 'Empresas activas, trials, MRR, cobros fallidos y alertas.'],
  ['Empresas y clientes', 'Fase 1', 'Buscador y ficha 360° de cada empresa.'],
  ['Soporte', 'Fase 1', 'Tickets con contexto del cliente, fuera de la app de clientes.'],
  ['Billing', 'Fase 2', 'Planes, cobros, reembolsos y extensiones con motivo registrado.'],
  ['Operación SRI', 'Fase 3', 'Comprobantes rechazados, reintentos y certificados por vencer.'],
  ['Auditoría', 'Fase 4', 'Bitácora interna consultable y alertas.'],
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
    <main className="page">
      <div className="topbar">
        <div>
          <div className="brand">ContabFlow · App interna</div>
          <h1>Hola, {actor.email}</h1>
          <p className="muted">Fase 0 lista: acceso interno separado, con rol, MFA y bitácora. Todavía no se muestran datos de clientes.</p>
          <span className="badge">Rol: {actor.role}</span>
        </div>
        <LogoutButton />
      </div>
      <section className="grid" aria-label="Módulos futuros">
        {MODULES.map(([title, phase, description]) => (
          <article className="module" key={title}>
            <div className="phase">{phase}</div>
            <h2>{title}</h2>
            <p className="muted">{description}</p>
            <p className="muted">No disponible todavía.</p>
          </article>
        ))}
      </section>
    </main>
  );
}
