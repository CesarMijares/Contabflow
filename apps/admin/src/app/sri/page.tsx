import { AppShell } from '../app-shell';
import { requireActor } from '../require-actor';
import { sriOverview } from '@/lib/sri-data';
import { CERT_STATUS_LABEL, filterSri } from '@/lib/fase3';
import { formatDate, planLabel } from '@/lib/fase1';

export const dynamic = 'force-dynamic';
export default async function SriPage({ searchParams }: { searchParams: Promise<{ q?: string; filtro?: string }> }) {
  const { actor, allowed } = await requireActor('sri:view');
  const sp = await searchParams;
  let data: Awaited<ReturnType<typeof sriOverview>> | null = null;
  let error = '';
  if (allowed) { try { data = await sriOverview(); } catch { error = 'No se pudo cargar la operación SRI.'; } }
  const rows = data ? filterSri(data.rows, sp.q || '', sp.filtro || '') : [];
  const t = data?.totals;
  return (
    <AppShell actor={actor} active="/sri" crumb="ContabFlow · Equipo / Operación SRI" title="Operación SRI">
      {!allowed ? <div className="error">Tu rol ({actor.role}) no tiene permiso sri:view.</div> : <>
        {t ? <section className="stats" aria-label="Resumen SRI">
          <a className="stat stat-link" href="/sri?filtro=rechazados"><div className="k">Rechazados</div><div className="v">{t.rechazados}</div><p className="muted">Comprobantes que el SRI no autorizó</p></a>
          <a className="stat stat-link" href="/sri?filtro=pendientes"><div className="k">Pendientes</div><div className="v">{t.pendientes}</div><p className="muted">En cola de reintentos automática</p></a>
          <a className="stat stat-link" href="/sri?filtro=revision"><div className="k">Requieren revisión</div><div className="v">{t.requiereRevision}</div><p className="muted">Agotaron reintentos o marcados a mano</p></a>
          <a className="stat stat-link" href="/sri?filtro=cert_alerta"><div className="k">Certificados en alerta</div><div className="v">{t.certAlerta}</div><p className="muted">{t.sinCertificado} empresas sin certificado</p></a>
          <a className="stat stat-link" href="/sri?filtro=recurrentes"><div className="k">Errores recurrentes</div><div className="v">{t.recurrentes}</div><p className="muted">Empresas con 3+ comprobantes con problema</p></a>
        </section> : null}
        <p className="muted">{rows.length} empresas. El reintento adelanta la cola existente del SRI (mismo XML firmado); los rechazados se corrigen con solicitud de revisión, nunca editando como el cliente.</p>
        <form className="filters" method="get">
          <input name="q" placeholder="Buscar empresa o RUC…" defaultValue={sp.q || ''} aria-label="Buscar" />
          <select name="filtro" defaultValue={sp.filtro || ''} aria-label="Filtro SRI">
            <option value="">Todas las empresas</option>
            <option value="problemas">Con problemas SRI</option>
            <option value="rechazados">Con rechazados</option>
            <option value="pendientes">Con pendientes</option>
            <option value="revision">Requieren revisión</option>
            <option value="recurrentes">Errores recurrentes (3+)</option>
            <option value="sin_certificado">Sin certificado</option>
            <option value="cert_alerta">Certificado vencido/por vencer/sin verificar</option>
          </select>
          <button type="submit">Filtrar</button><a className="button-link" href="/sri">Limpiar</a>
        </form>
        {error ? <div className="error" role="alert">{error}</div> : null}
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Empresa</th><th>Plan</th><th>Certificado</th><th>Rechazados</th><th>Pendientes</th><th>Errores</th><th>Revisión</th><th>Último problema</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.companyId}>
              <td><a href={`/sri/${r.companyId}`}><strong>{r.name}</strong></a>{r.isTestAccount ? ' · prueba' : ''}<div className="muted small">{r.ruc || 'Sin RUC'}</div></td>
              <td>{planLabel(r.plan)}</td>
              <td><span className={`pill cert-${r.cert}`}>{CERT_STATUS_LABEL[r.cert]}</span>
                {r.certVigencia ? <div className="muted small">vence {formatDate(r.certVigencia)}</div> : null}</td>
              <td>{r.rechazados || '—'}</td><td>{r.pendientes || '—'}</td><td>{r.errores || '—'}</td>
              <td>{r.requiereRevision || '—'}</td>
              <td className="nowrap">{r.ultimoProblema ? formatDate(r.ultimoProblema) : '—'}</td>
            </tr>))}
            {rows.length === 0 ? <tr><td colSpan={8} className="muted">Ninguna empresa coincide con el filtro.</td></tr> : null}
          </tbody></table></div>
      </>}
    </AppShell>
  );
}
