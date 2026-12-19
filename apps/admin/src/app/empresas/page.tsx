import { AppShell } from '../app-shell';
import { requireActor } from '../require-actor';
import { listCompanies } from '@/lib/data';
import { filterCompanies, formatDate, planLabel, subscriptionLabel } from '@/lib/fase1';

export const dynamic = 'force-dynamic';

export default async function EmpresasPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { actor, allowed } = await requireActor('empresas:view');
  const sp = await searchParams;
  let companies: Awaited<ReturnType<typeof listCompanies>> = [];
  let error = '';
  if (allowed) { try { companies = await listCompanies(); } catch { error = 'No se pudieron cargar las empresas.'; } }
  const rows = filterCompanies(companies, sp.q);
  return (
    <AppShell actor={actor} active="/empresas" crumb="ContabFlow · Equipo / Empresas" title="Empresas y clientes">
      {!allowed ? <div className="error">Tu rol ({actor.role}) no tiene permiso empresas:view.</div> : <>
        <p className="muted">{rows.length} de {companies.length} empresas. Busca por nombre, razón social, RUC o correo del dueño.</p>
        <form className="filters" method="get">
          <input name="q" placeholder="Buscar empresa, RUC o correo…" defaultValue={sp.q || ''} aria-label="Buscar" />
          <button type="submit">Buscar</button><a className="button-link" href="/empresas">Limpiar</a>
        </form>
        {error ? <div className="error" role="alert">{error}</div> : null}
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Empresa</th><th>RUC</th><th>Plan</th><th>Suscripción</th><th>Vence</th><th>Dueño</th><th>Alta</th></tr></thead>
          <tbody>{rows.map((c) => (
            <tr key={c.id}>
              <td><a href={`/empresas/${c.id}`}><strong>{c.name}</strong></a>{c.isTestAccount ? <span className="pill st-open"> prueba</span> : null}<div className="muted small">{c.legalName}</div></td>
              <td className="nowrap">{c.ruc || '—'}</td>
              <td><span className="pill plan">{planLabel(c.plan)}</span></td>
              <td>{subscriptionLabel(c.subscriptionStatus)}</td>
              <td className="nowrap">{formatDate(c.planExpiresAt)}</td>
              <td>{c.ownerEmail || '—'}</td>
              <td className="nowrap">{formatDate(c.createdAt)}</td>
            </tr>))}
            {rows.length === 0 ? <tr><td colSpan={7} className="muted">Sin empresas para esta búsqueda.</td></tr> : null}
          </tbody></table></div>
      </>}
    </AppShell>
  );
}
