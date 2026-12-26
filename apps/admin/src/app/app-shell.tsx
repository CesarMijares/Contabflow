import type { ReactNode } from 'react';
import { can } from '@/lib/access';
import type { InternalActor } from '@/lib/internal-user';
import { LogoutButton } from './logout-button';

const NAV = [
  { href: '/', label: '▦ Panel general', perm: 'panel:view' },
  { href: '/empresas', label: '▤ Empresas y clientes', perm: 'empresas:view' },
  { href: '/soporte', label: '✉ Soporte', perm: 'soporte:view' },
  { href: '/billing', label: '◈ Billing', perm: 'billing:view' },
  { href: '/legal', label: '§ Legal', perm: 'legal:view' },
  { href: '/sri', label: '✓ Operación SRI', perm: 'sri:view' },
  { href: '/alertas', label: '⚠ Alertas', perm: 'panel:view' },
  { href: '/uso', label: '◔ Uso', perm: 'uso:view' },
  { href: '/cuentas-canceladas', label: '✕ Cuentas canceladas', perm: 'cuentas:view' },
  { href: '/ruta-api', label: '⇄ API Ruta Mayorista', perm: 'ruta:view' },
  { href: '/mfa', label: '⚿ Verificación en dos pasos', perm: 'mfa:reset' },
  { href: '/auditoria', label: '☰ Auditoría', perm: 'auditoria:view' },
] as const;

export function AppShell({ actor, active, crumb, title, children }: { actor: InternalActor; active: string; crumb: string; title: string; children: ReactNode }) {
  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark">C</div><div>
          <div className="brand-name">Contab<span>Flow</span></div>
          <div className="brand-sub">App interna · Equipo</div>
        </div></div>
        <nav className="nav" aria-label="Módulos internos">
          <div className="nav-label">General</div>
          {NAV.filter((n) => can(actor.role, n.perm)).map((n) => (
            <a key={n.href} href={n.href} className={active === n.href ? 'active' : ''}>{n.label}</a>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="user-chip"><div className="avatar">{actor.email.slice(0, 1).toUpperCase()}</div>
            <div><div className="who">{actor.email}</div><div className="role">{actor.role}</div></div>
          </div>
          <LogoutButton />
        </div>
      </aside>
      <div className="main">
        <header className="topbar"><div><div className="crumb">{crumb}</div><h1>{title}</h1></div>
          <span className="badge">Rol: {actor.role}</span></header>
        <main className="page">{children}</main>
      </div>
    </div>
  );
}
