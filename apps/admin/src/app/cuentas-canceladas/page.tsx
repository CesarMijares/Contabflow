import { AppShell } from '../app-shell';
import { requireActor } from '../require-actor';
import { can } from '@/lib/access';
import { listDeletionCandidates, listRecentDeletions } from '@/lib/cuentas-data';
import { formatDate } from '@/lib/fase1';
import { CuentasActions } from './cuentas-actions';

export const dynamic = 'force-dynamic';

export default async function CuentasCanceladasPage() {
  const { actor, allowed } = await requireActor('cuentas:view');
  const canManage = can(actor.role, 'cuentas:manage');
  let candidates: Awaited<ReturnType<typeof listDeletionCandidates>> = [];
  let deleted: Awaited<ReturnType<typeof listRecentDeletions>> = [];
  let error = '';
  if (allowed) {
    try {
      [candidates, deleted] = await Promise.all([listDeletionCandidates(), listRecentDeletions()]);
    } catch { error = 'No se pudieron cargar las cuentas canceladas.'; }
  }
  const listas = candidates.filter((c) => c.status.eligible).length;
  return (
    <AppShell actor={actor} active="/cuentas-canceladas" crumb="ContabFlow · Equipo / Cuentas canceladas" title="Cuentas canceladas">
      {!allowed ? <div className="error">Tu rol ({actor.role}) no tiene permiso cuentas:view.</div> : <>
        <p className="muted">Borrado de datos al cumplirse el plazo del acuerdo de encargo: 30 días para exportar tras el vencimiento y borrado en un máximo de 90 días. Nada se borra solo: cada borrado lo confirma un rol con cuentas:manage, con motivo y escribiendo el RUC. <strong>El borrado no se puede deshacer.</strong></p>
        {error ? <div className="error" role="alert">{error}</div> : null}
        <section className="stats" aria-label="Resumen de cuentas canceladas">
          <div className="stat"><div className="k">Canceladas</div><div className="v">{candidates.length}</div><p className="muted">con cancelación solicitada</p></div>
          <div className="stat"><div className="k">Listas para borrar</div><div className="v">{listas}</div><p className="muted">plazo de exportación vencido</p></div>
          <div className="stat"><div className="k">Borradas recientemente</div><div className="v">{deleted.length}</div><p className="muted">últimas 20 registradas</p></div>
        </section>
        <h2 className="section-title">Cuentas canceladas</h2>
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Empresa</th><th>Venció el plan</th><th>Exportar hasta</th><th>Borrar antes del</th><th>Estado</th><th></th></tr></thead>
          <tbody>{candidates.map((c) => (
            <tr key={c.companyId}>
              <td><a href={`/empresas/${c.companyId}`}><strong>{c.nombre || 'Sin nombre'}</strong></a>
                <div className="muted small">{c.ruc || 'Sin RUC'}{c.solicitadaAt ? ` · canceló ${formatDate(c.solicitadaAt)}` : ''}</div></td>
              <td className="nowrap">{c.status.eligible ? c.status.expiresOn : '—'}</td>
              <td className="nowrap">{c.status.exportUntil || '—'}</td>
              <td className="nowrap">{c.status.eligible ? c.status.deleteBy : '—'}</td>
              <td>{c.status.eligible
                ? <span className="pill sev-critica">{c.status.overdue ? 'Fuera de plazo' : 'Lista para borrar'}</span>
                : <span className="pill">Todavía puede exportar</span>}
                {!c.status.eligible ? <div className="muted small">{c.status.reason}</div> : null}</td>
              <td>{c.status.eligible
                ? <CuentasActions companyId={c.companyId} nombre={c.nombre} ruc={c.ruc} canManage={canManage} />
                : null}</td>
            </tr>))}
            {candidates.length === 0 ? <tr><td colSpan={6} className="muted">No hay cuentas canceladas.</td></tr> : null}
          </tbody></table></div>
        <h2 className="section-title">Borradas recientemente</h2>
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Empresa (id)</th><th>Fecha</th><th>Documentos</th><th>Archivos</th><th>Accesos borrados</th></tr></thead>
          <tbody>{deleted.map((d) => (
            <tr key={d.companyId}>
              <td className="mono small">{d.companyId}</td>
              <td className="nowrap">{formatDate(d.deletedAt)}</td>
              <td>{d.docs}</td><td>{d.blobs}</td><td>{d.usersDeleted}</td>
            </tr>))}
            {deleted.length === 0 ? <tr><td colSpan={5} className="muted">Todavía no se ha borrado ninguna cuenta.</td></tr> : null}
          </tbody></table></div>
      </>}
    </AppShell>
  );
}
