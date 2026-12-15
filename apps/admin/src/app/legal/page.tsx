import { AppShell } from '../app-shell';
import { requireActor } from '../require-actor';
import { listLegalRows } from '@/lib/legal-data';
import { contractStatusLabel, filterLegal } from '@/lib/legal';
import { money, PLAN_PRICES } from '@/lib/fase2';
import { formatDate, planLabel } from '@/lib/fase1';

export const dynamic = 'force-dynamic';
export default async function LegalPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const { actor, allowed } = await requireActor('legal:view');
  const sp = await searchParams;
  let rows: Awaited<ReturnType<typeof listLegalRows>> = [];
  let error = '';
  if (allowed) { try { rows = await listLegalRows(); } catch { error = 'No se pudo cargar Legal.'; } }
  const filtered = filterLegal(rows, sp);
  const alerts = rows.filter((r) => r.alert);
  return (
    <AppShell actor={actor} active="/legal" crumb="ContabFlow · Equipo / Legal" title="Legal · Contratos con clientes">
      {!allowed ? <div className="error">Tu rol ({actor.role}) no tiene permiso legal:view.</div> : <>
        {alerts.length ? <div className="error" role="alert">
          <strong>{alerts.length} empresa(s) paga(s) activa(s) sin contrato aceptado vigente:</strong>{' '}
          {alerts.map((r) => r.company.name).join(', ')}. Genera y envía su contrato cuanto antes.
        </div> : null}
        <p className="muted">{filtered.length} de {rows.length} empresas. Contrato por empresa con plantilla versionada, snapshot, hash y evidencia de aceptación. La firma electrónica llega en una segunda vuelta.</p>
        <form className="filters" method="get">
          <input name="q" placeholder="Buscar empresa, RUC o correo…" defaultValue={sp.q || ''} aria-label="Buscar" />
          <select name="status" defaultValue={sp.status || ''} aria-label="Estado de contrato">
            <option value="">Todos los estados</option>
            <option value="alert">⚠ Pagas sin contrato</option>
            <option value="sin_contrato">Sin contrato</option><option value="draft">Borrador</option>
            <option value="sent">Enviado</option><option value="accepted">Aceptado</option>
            <option value="por_vencer">Por vencer (30 días)</option><option value="vencido">Vencido</option>
          </select>
          <button type="submit">Filtrar</button><a className="button-link" href="/legal">Limpiar</a>
        </form>
        {error ? <div className="error" role="alert">{error}</div> : null}
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Empresa</th><th>Contrato</th><th>Plan / precio</th><th>Vigencia</th><th>Evidencia</th></tr></thead>
          <tbody>{filtered.map((r) => (
            <tr key={r.company.id}>
              <td><a href={`/legal/${r.company.id}`}><strong>{r.company.name}</strong></a>
                {r.company.isTestAccount ? <span className="pill st-open"> prueba</span> : null}
                {r.alert ? <span className="pill sla-overdue"> sin contrato</span> : null}
                <div className="muted small">{r.company.ruc} · {r.company.ownerEmail}</div></td>
              <td><span className={`pill legal-${r.status}`}>{contractStatusLabel(r.status)}</span>
                {r.contract ? <div className="muted small">{r.contract.templateVersion}</div> : null}</td>
              <td>{planLabel(r.company.plan)}<div className="muted small">{PLAN_PRICES[r.company.plan] ? `${money(PLAN_PRICES[r.company.plan])}/mes` : 'sin cobro'}</div></td>
              <td className="nowrap">{r.contract ? <>{formatDate(r.contract.startsAt)}<div className="muted small">hasta {formatDate(r.contract.endsAt)}</div></> : '—'}</td>
              <td>{r.contract?.acceptance
                ? <>{r.contract.acceptance.name}<div className="muted small">{formatDate(r.contract.acceptance.acceptedAt)} · {r.contract.acceptance.channel}</div></>
                : r.contract?.sentAt ? <>Enviado<div className="muted small">{formatDate(r.contract.sentAt)} a {r.contract.sentTo}</div></> : '—'}</td>
            </tr>))}
            {filtered.length === 0 ? <tr><td colSpan={5} className="muted">Sin empresas para este filtro.</td></tr> : null}
          </tbody></table></div>
      </>}
    </AppShell>
  );
}
