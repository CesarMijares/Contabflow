import { AppShell } from '../app-shell';
import { requireActor } from '../require-actor';
import { listTickets } from '@/lib/data';
import { filterTickets, formatDate, priorityLabel, slaState, statusLabel, TICKET_PRIORITIES, TICKET_STATUS, isOpenTicket } from '@/lib/fase1';

export const dynamic = 'force-dynamic';

export default async function SoportePage({ searchParams }: { searchParams: Promise<{ status?: string; priority?: string; q?: string }> }) {
  const { actor, allowed } = await requireActor('soporte:view');
  const sp = await searchParams;
  let tickets: Awaited<ReturnType<typeof listTickets>> = [];
  let error = '';
  if (allowed) { try { tickets = await listTickets(); } catch { error = 'No se pudieron cargar los tickets.'; } }
  const rows = filterTickets(tickets, sp);
  return (
    <AppShell actor={actor} active="/soporte" crumb="ContabFlow · Equipo / Soporte" title="Soporte">
      {!allowed ? <div className="error">Tu rol ({actor.role}) no tiene permiso soporte:view.</div> : <>
        <p className="muted">{tickets.filter(isOpenTicket).length} abiertos de {tickets.length} tickets recientes. Haz clic en un ticket para ver trazabilidad y responder.</p>
        <form className="filters" method="get">
          <input name="q" placeholder="Buscar: SOP, empresa, RUC, correo, asunto…" defaultValue={sp.q || ''} aria-label="Buscar" />
          <select name="status" defaultValue={sp.status || ''} aria-label="Estado"><option value="">Todos los estados</option>{Object.entries(TICKET_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select name="priority" defaultValue={sp.priority || ''} aria-label="Prioridad"><option value="">Todas las prioridades</option>{Object.entries(TICKET_PRIORITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <button type="submit">Filtrar</button>
          <a className="button-link" href="/soporte">Limpiar</a>
        </form>
        {error ? <div className="error" role="alert">{error}</div> : null}
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Ticket</th><th>Empresa</th><th>Asunto</th><th>Prioridad</th><th>Estado</th><th>SLA respuesta</th><th>Creado</th></tr></thead>
          <tbody>{rows.map((t) => { const sla = slaState(t.slaResponseDueAt, t.responseStartedAt); return (
            <tr key={t.id}>
              <td><a href={`/soporte/${t.id}`}><strong>{t.number}</strong></a><div className="muted small">{t.moduleLabel}</div></td>
              <td>{t.companyId ? <a href={`/empresas/${t.companyId}`}>{t.companyName || t.companyId}</a> : t.companyName}<div className="muted small">{t.companyRuc}</div></td>
              <td>{t.subject}<div className="muted small">{t.reporterFullName} · {t.reporterEmail}</div></td>
              <td><span className={`pill prio-${t.priority}`}>{priorityLabel(t.priority)}</span></td>
              <td><span className={`pill st-${t.status}`}>{statusLabel(t.status)}</span></td>
              <td><span className={`pill sla-${sla.state}`}>{sla.label}</span></td>
              <td className="nowrap">{formatDate(t.createdAt)}</td>
            </tr>); })}
            {rows.length === 0 ? <tr><td colSpan={7} className="muted">Sin tickets para este filtro.</td></tr> : null}
          </tbody></table></div>
      </>}
    </AppShell>
  );
}
