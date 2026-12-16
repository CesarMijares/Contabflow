import { cookies } from 'next/headers';
import { AppShell } from '../../../app-shell';
import { requireActor } from '../../../require-actor';
import { can } from '@/lib/access';
import { impersonationActive, CERT_STATUS_LABEL, SRI_CLASS_LABEL } from '@/lib/fase3';
import { IMPERSONATION_COOKIE, getImpersonation, impersonationView } from '@/lib/sri-data';
import { formatDate, planLabel, priorityLabel, statusLabel, subscriptionLabel } from '@/lib/fase1';
import { money } from '@/lib/fase2';
import { ExitImpersonation } from '../impersonate-form';

export const dynamic = 'force-dynamic';
export default async function VerComoSoportePage({ params }: { params: Promise<{ id: string }> }) {
  const { actor } = await requireActor('empresas:view');
  const { id } = await params;
  const sessionId = (await cookies()).get(IMPERSONATION_COOKIE)?.value || '';
  const session = sessionId ? await getImpersonation(sessionId).catch(() => null) : null;
  const active = can(actor.role, 'impersonacion:use')
    && impersonationActive(session, actor.uid, id);
  const view = active ? await impersonationView(id).catch(() => null) : null;
  const c = view?.detail.company;
  return (
    <AppShell actor={actor} active="/empresas" crumb="ContabFlow · Equipo / Empresas / Vista de soporte" title={c ? c.name : 'Vista de soporte'}>
      {!active ? <>
        <div className="error">No hay una vista de soporte activa para esta empresa (expiró a los 30 minutos, ya saliste, o tu rol no tiene permiso impersonacion:use).</div>
        <p><a href={`/empresas/${id}`}>← Volver a la ficha de la empresa</a> para iniciarla con motivo.</p>
      </> : !view || !c ? <div className="error">Empresa no encontrada.</div> : <>
        <div className="impersonation-banner" role="alert">
          <strong>Estás viendo como soporte — solo lectura.</strong>{' '}
          Sesión de 30 minutos hasta {session?.expiresAt ? formatDate(session.expiresAt) : '—'}.
          Motivo: {session?.reason}. Nada de lo que veas aquí puede editarse como el cliente;
          las correcciones van como acciones puntuales con motivo en Billing, Legal u Operación SRI.
          <div className="actions-row" style={{ marginTop: 10 }}><ExitImpersonation companyId={id} /></div>
        </div>
        <section className="stats">
          <article className="stat"><div className="k">Plan</div><div className="v small-v">{planLabel(c.plan)}</div><p className="muted">{subscriptionLabel(c.subscriptionStatus)} · vence {formatDate(c.planExpiresAt)}</p></article>
          <article className="stat"><div className="k">Usuarios</div><div className="v">{view.detail.members.length}</div><p className="muted">Dueño: {c.ownerEmail || '—'}</p></article>
          <article className="stat"><div className="k">Tickets abiertos</div><div className="v">{view.detail.openTickets}</div><p className="muted">{view.detail.tickets.length} en total</p></article>
          <article className="stat"><div className="k">Problemas SRI</div><div className="v">{view.sri?.problems.length ?? 0}</div><p className="muted">Certificado: {view.sri ? CERT_STATUS_LABEL[view.sri.cert.status] : '—'}</p></article>
        </section>
        <div className="card-wide"><h2>Datos clave</h2>
          <dl className="dl">
            <div><dt>Razón social</dt><dd>{c.legalName || '—'}</dd></div>
            <div><dt>RUC</dt><dd>{c.ruc || '—'}</dd></div>
            <div><dt>Estado</dt><dd>{c.status}{c.isTestAccount ? ' · cuenta de prueba' : ''}</dd></div>
            <div><dt>Alta</dt><dd>{formatDate(c.createdAt)}</dd></div>
          </dl>
        </div>
        <h2 className="section-title">Últimas facturas (solo lectura)</h2>
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Número</th><th>Cliente</th><th>Fecha</th><th>Total</th><th>Estado SRI</th></tr></thead>
          <tbody>{view.facturas.map((f) => (
            <tr key={f.id}><td><strong>{f.numero}</strong></td><td>{f.clienteNombre || '—'}</td>
              <td className="nowrap">{f.fechaEmision ? formatDate(f.fechaEmision) : '—'}</td><td>{money(f.total)}</td>
              <td><span className={`pill sri-${f.clase}`}>{f.estadoSRI}</span> <span className="muted small">{SRI_CLASS_LABEL[f.clase]}</span></td></tr>))}
            {view.facturas.length === 0 ? <tr><td colSpan={5} className="muted">Sin facturas registradas.</td></tr> : null}
          </tbody></table></div>
        <h2 className="section-title">Usuarios</h2>
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Usuario</th><th>Correo</th><th>Rol</th></tr></thead>
          <tbody>{view.detail.members.map((m) => (
            <tr key={m.uid}><td><strong>{m.name}</strong></td><td>{m.email || '—'}</td><td>{m.role}</td></tr>))}
            {view.detail.members.length === 0 ? <tr><td colSpan={3} className="muted">Sin usuarios.</td></tr> : null}
          </tbody></table></div>
        <h2 className="section-title">Tickets recientes</h2>
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Ticket</th><th>Asunto</th><th>Prioridad</th><th>Estado</th></tr></thead>
          <tbody>{view.detail.tickets.slice(0, 10).map((t) => (
            <tr key={t.id}><td><strong>{t.number}</strong></td><td>{t.subject}</td><td>{priorityLabel(t.priority)}</td><td>{statusLabel(t.status)}</td></tr>))}
            {view.detail.tickets.length === 0 ? <tr><td colSpan={4} className="muted">Sin tickets.</td></tr> : null}
          </tbody></table></div>
      </>}
    </AppShell>
  );
}
