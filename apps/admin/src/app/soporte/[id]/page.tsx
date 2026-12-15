import { AppShell } from '../../app-shell';
import { requireActor } from '../../require-actor';
import { getTicketDetail } from '@/lib/data';
import { can } from '@/lib/access';
import { formatDate, planLabel, priorityLabel, slaState, statusLabel } from '@/lib/fase1';
import { TicketActions } from './ticket-actions';

export const dynamic = 'force-dynamic';
const ACTION_LABELS: Record<string, string> = { created: 'Creado por el cliente', support_reply: 'SOPORTE → CLIENTE', client_reply: 'CLIENTE → SOPORTE', status_updated: 'Cambio de estado', priority_changed: 'Cambio de prioridad', client_resolved: 'Cliente marcó resuelto', ai_triage: 'Diagnóstico IA (interno)' };

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { actor, allowed } = await requireActor('soporte:view');
  const { id } = await params;
  const detail = allowed ? await getTicketDetail(id).catch(() => null) : null;
  return (
    <AppShell actor={actor} active="/soporte" crumb="ContabFlow · Equipo / Soporte / Ticket" title={detail ? `${detail.ticket.number} · ${detail.ticket.subject}` : 'Ticket'}>
      {!allowed ? <div className="error">Tu rol no tiene permiso soporte:view.</div>
      : !detail ? <div className="error">Ticket no encontrado.</div> : <>
        <p><a href="/soporte">← Volver a la bandeja</a></p>
        <section className="stats">
          <article className="stat"><div className="k">Estado</div><div className="v small-v">{statusLabel(detail.ticket.status)}</div><p className="muted">Prioridad {priorityLabel(detail.ticket.priority)} · canal {detail.ticket.channel}</p></article>
          <article className="stat"><div className="k">SLA primera respuesta</div><div className="v small-v">{slaState(detail.ticket.slaResponseDueAt, detail.ticket.responseStartedAt).label}</div><p className="muted">Vence {formatDate(detail.ticket.slaResponseDueAt)}</p></article>
          <article className="stat"><div className="k">SLA solución</div><div className="v small-v">{slaState(detail.ticket.slaResolutionDueAt, detail.ticket.resolvedAt).label}</div><p className="muted">Vence {formatDate(detail.ticket.slaResolutionDueAt)}</p></article>
          <article className="stat"><div className="k">Empresa</div><div className="v small-v">{detail.company ? <a href={`/empresas/${detail.company.id}`}>{detail.company.name}</a> : detail.ticket.companyName}</div>
            <p className="muted">{detail.ticket.companyRuc}{detail.company ? ` · plan ${planLabel(detail.company.plan)}` : ''}</p></article>
        </section>
        <div className="card-wide"><h2>Descripción</h2>
          <p className="muted">{detail.ticket.moduleLabel} · {detail.ticket.reporterFullName} ({detail.ticket.reporterEmail}) · {formatDate(detail.ticket.createdAt)}</p>
          <p className="pre">{detail.ticket.description || '—'}</p>
          {detail.ticket.solution ? <><h2>Solución registrada</h2><p className="pre">{detail.ticket.solution}</p></> : null}
        </div>
        <h2 className="section-title">Trazabilidad</h2>
        <div className="timeline">{detail.events.map((e) => (
          <article key={e.id} className={`event ${e.visibility === 'internal' ? 'internal' : ''}`}>
            <div className="event-head"><strong>{ACTION_LABELS[e.action] || e.action}</strong><span className="muted small">{formatDate(e.createdAt)}</span></div>
            <div className="muted small">{e.actorName || e.actorEmail}{e.visibility === 'internal' ? ' · interno' : ''}</div>
            <p className="pre">{e.message}</p>
          </article>))}
          {detail.events.length === 0 ? <p className="muted">Sin eventos registrados.</p> : null}
        </div>
        {can(actor.role, 'soporte:reply')
          ? <TicketActions id={detail.ticket.id} status={detail.ticket.status} priority={detail.ticket.priority} solution={detail.ticket.solution} internalNotes={detail.ticket.internalNotes} />
          : <div className="card-wide"><p className="muted">Tu rol ({actor.role}) solo puede ver este ticket; responder exige soporte:reply.</p></div>}
      </>}
    </AppShell>
  );
}
