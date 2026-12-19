import { headers } from 'next/headers';
import { AppShell } from '../app-shell';
import { requireActor } from '../require-actor';
import { listAuditLogs, writeAudit } from '@/lib/audit';
import { CHAIN_STATUS_LABEL, filterAudit, verifyAuditChain } from '@/lib/fase4';
import { formatDate } from '@/lib/fase1';

export const dynamic = 'force-dynamic';

const ACTIONS = [
  'login', 'logout', 'access_denied', 'soporte_reply', 'soporte_status',
  'billing_action', 'legal_action', 'legal_accept', 'sri_action',
  'impersonation_start', 'impersonation_end', 'auditoria_view', 'alertas_view',
];

export default async function AuditoriaPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; action?: string; result?: string; target?: string; from?: string; to?: string }>;
}) {
  const { actor, allowed } = await requireActor('auditoria:view');
  const sp = await searchParams;
  const h = await headers();
  const request = new Request('https://admin.iatalenthub.com/auditoria', { headers: h });
  if (!allowed) {
    await writeAudit({ request, action: 'access_denied', result: 'denied', uid: actor.uid, email: actor.email, role: actor.role, reason: 'auditoria:view' }).catch(() => undefined);
  } else {
    await writeAudit({ request, action: 'auditoria_view', result: 'success', uid: actor.uid, email: actor.email, role: actor.role }).catch(() => undefined);
  }
  let verified: ReturnType<typeof verifyAuditChain> | null = null;
  let error = '';
  if (allowed) {
    try { verified = verifyAuditChain(await listAuditLogs(1000)); }
    catch { error = 'No se pudo cargar la bitácora en este momento.'; }
  }
  const rows = verified ? filterAudit([...verified.records].reverse(), sp).slice(0, 200) : [];
  const s = verified?.summary;
  return (
    <AppShell actor={actor} active="/auditoria" crumb="ContabFlow · Equipo / Auditoría" title="Auditoría">
      {!allowed ? <div className="error">Tu rol ({actor.role}) no tiene permiso auditoria:view. El intento quedó registrado.</div> : <>
        {s ? <section className="stats" aria-label="Integridad de la bitácora">
          <div className="stat"><div className="k">Estado de la cadena</div>
            <div className="v small-v">{s.intact ? '✓ Íntegra' : '⚠ Con problemas'}</div>
            <p className="muted">{s.chained} registros encadenados · cabeza #{s.headSeq ?? '—'}</p></div>
          <div className="stat"><div className="k">Alterados / rotos</div><div className="v">{s.altered} / {s.broken}</div>
            <p className="muted">Hash que no coincide o enlace perdido</p></div>
          <div className="stat"><div className="k">Legado sin cadena</div><div className="v">{s.legacy}</div>
            <p className="muted">Histórico anterior a la Fase 4, no es un error</p></div>
          <div className="stat"><div className="k">Registros leídos</div><div className="v">{s.total}</div>
            <p className="muted">Ventana acotada a los 1000 más recientes por lectura</p></div>
        </section> : null}
        <p className="muted">Bitácora append-only con cadena de hashes SHA-256: cada registro nuevo enlaza el hash del anterior en una transacción. Si alguien modifica o borra un registro encadenado, el verificador lo marca aquí.</p>
        <form className="filters" method="get">
          <input name="q" placeholder="Buscar actor, correo o motivo…" defaultValue={sp.q || ''} aria-label="Buscar actor" />
          <select name="action" defaultValue={sp.action || ''} aria-label="Acción">
            <option value="">Toda acción</option>
            {ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <select name="result" defaultValue={sp.result || ''} aria-label="Resultado">
            <option value="">Todo resultado</option>
            <option value="success">success</option>
            <option value="denied">denied</option>
            <option value="error">error</option>
          </select>
          <input name="target" placeholder="Empresa / objetivo…" defaultValue={sp.target || ''} aria-label="Empresa u objetivo" />
          <input type="date" name="from" defaultValue={sp.from || ''} aria-label="Desde" />
          <input type="date" name="to" defaultValue={sp.to || ''} aria-label="Hasta" />
          <button type="submit">Filtrar</button><a className="button-link" href="/auditoria">Limpiar</a>
        </form>
        {error ? <div className="error" role="alert">{error}</div> : null}
        <p className="muted small">Mostrando {rows.length} registros (máx. 200), del más reciente al más antiguo.</p>
        <div className="table-wrap"><table className="table">
          <thead><tr><th>#</th><th>Fecha</th><th>Actor</th><th>Acción</th><th>Resultado</th><th>Objetivo</th><th>Integridad</th><th>Detalle</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td>{r.seq ?? '—'}</td>
              <td className="nowrap">{formatDate(r.createdAt)}</td>
              <td>{r.email || r.uid || '—'}{r.role ? <div className="muted small">{r.role}</div> : null}</td>
              <td>{r.action}</td>
              <td><span className={`pill audit-${r.result}`}>{r.result}</span></td>
              <td className="mono">{r.target || '—'}</td>
              <td><span className={`pill chain-${r.chain}`}>{CHAIN_STATUS_LABEL[r.chain]}</span></td>
              <td><details><summary>Ver</summary>
                <div className="muted small">
                  {r.reason ? <p>Motivo: {r.reason}</p> : null}
                  {r.chainNote ? <p>{r.chainNote}</p> : null}
                  <p className="mono">id: {r.id}</p>
                  {r.hash ? <p className="mono">hash: {r.hash}</p> : null}
                  {r.prevHash ? <p className="mono">prev: {r.prevHash}</p> : null}
                  {r.ip ? <p>IP: {r.ip}</p> : null}
                  {r.userAgent ? <p>UA: {r.userAgent}</p> : null}
                </div></details></td>
            </tr>))}
            {rows.length === 0 ? <tr><td colSpan={8} className="muted">Ningún registro coincide con el filtro.</td></tr> : null}
          </tbody></table></div>
      </>}
    </AppShell>
  );
}
