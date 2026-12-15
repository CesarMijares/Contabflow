import { AppShell } from '../app-shell';
import { requireActor } from '../require-actor';
import { listBillingCompanies } from '@/lib/billing-data';
import { filterBilling, isCourtesy, isExpired, money, PLAN_PRICES } from '@/lib/fase2';
import { formatDate, planLabel, subscriptionLabel } from '@/lib/fase1';

export const dynamic = 'force-dynamic';
export default async function BillingPage({ searchParams }: { searchParams: Promise<{ q?: string; plan?: string; status?: string }> }) {
  const { actor, allowed } = await requireActor('billing:view');
  const sp = await searchParams;
  let companies: Awaited<ReturnType<typeof listBillingCompanies>> = [];
  let error = '';
  if (allowed) { try { companies = await listBillingCompanies(); } catch { error = 'No se pudo cargar billing.'; } }
  const rows = filterBilling(companies, sp);
  return (
    <AppShell actor={actor} active="/billing" crumb="ContabFlow · Equipo / Billing" title="Billing">
      {!allowed ? <div className="error">Tu rol ({actor.role}) no tiene permiso billing:view.</div> : <>
        <p className="muted">{rows.length} de {companies.length} empresas. Abre una empresa para cambiar plan, extender prueba, dar cortesía o registrar reembolso, siempre con motivo.</p>
        <form className="filters" method="get">
          <input name="q" placeholder="Buscar empresa, RUC o correo…" defaultValue={sp.q || ''} aria-label="Buscar" />
          <select name="plan" defaultValue={sp.plan || ''} aria-label="Plan">
            <option value="">Todos los planes</option><option value="trial">Prueba</option><option value="basic">Básico</option>
            <option value="pro">Profesional</option><option value="enterprise">Empresarial</option>
          </select>
          <select name="status" defaultValue={sp.status || ''} aria-label="Estado">
            <option value="">Todos los estados</option><option value="active">Activa</option><option value="trialing">En prueba</option>
            <option value="past_due">Pago vencido</option><option value="overdue">Vencidas / por cobrar</option><option value="canceled">Cancelada</option>
          </select>
          <button type="submit">Filtrar</button><a className="button-link" href="/billing">Limpiar</a>
        </form>
        {error ? <div className="error" role="alert">{error}</div> : null}
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Empresa</th><th>Plan</th><th>Suscripción</th><th>Vence</th><th>Último pago</th><th>Dueño</th></tr></thead>
          <tbody>{rows.map((c) => (
            <tr key={c.id}>
              <td><a href={`/billing/${c.id}`}><strong>{c.name}</strong></a>{c.isTestAccount ? <span className="pill st-open"> prueba</span> : null}
                {isCourtesy(c) ? <span className="pill st-in_progress"> cortesía</span> : null}<div className="muted small">{c.ruc}</div></td>
              <td><span className="pill plan">{planLabel(c.plan)}</span><div className="muted small">{PLAN_PRICES[c.plan] ? `${money(PLAN_PRICES[c.plan])}/mes` : 'sin cobro'}</div></td>
              <td>{subscriptionLabel(c.subscriptionStatus)}{isExpired(c) && c.plan !== 'trial' ? <span className="pill sla-overdue"> vencido</span> : null}</td>
              <td className="nowrap">{formatDate(c.planExpiresAt)}</td>
              <td className="nowrap">{c.lastPaymentAt ? <>{formatDate(c.lastPaymentAt)}<div className="muted small">{c.lastPaymentAmount ? money(c.lastPaymentAmount) : ''} {c.lastPaymentSource}</div></> : '—'}</td>
              <td>{c.ownerEmail || '—'}</td>
            </tr>))}
            {rows.length === 0 ? <tr><td colSpan={6} className="muted">Sin empresas para este filtro.</td></tr> : null}
          </tbody></table></div>
      </>}
    </AppShell>
  );
}
