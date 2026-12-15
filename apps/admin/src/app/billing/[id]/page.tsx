import { AppShell } from '../../app-shell';
import { requireActor } from '../../require-actor';
import { billingHistory, listBillingCompanies } from '@/lib/billing-data';
import { can } from '@/lib/access';
import { formatDate, planLabel, subscriptionLabel } from '@/lib/fase1';
import { money } from '@/lib/fase2';
import { BillingActions } from './billing-actions';

export const dynamic = 'force-dynamic';
export default async function BillingCompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { actor, allowed } = await requireActor('billing:view');
  const { id } = await params;
  const companies = allowed ? await listBillingCompanies().catch(() => []) : [];
  const c = companies.find((x) => x.id === id);
  const history = allowed && c ? await billingHistory(id).catch(() => []) : [];
  return (
    <AppShell actor={actor} active="/billing" crumb="ContabFlow · Equipo / Billing / Empresa" title={c ? c.name : 'Billing'}>
      {!allowed ? <div className="error">Tu rol ({actor.role}) no tiene permiso billing:view.</div>
      : !c ? <div className="error">Empresa no encontrada.</div> : <>
        <p><a href="/billing">← Volver a billing</a> · <a href={`/empresas/${c.id}`}>Ficha 360°</a></p>
        <section className="stats">
          <article className="stat"><div className="k">Plan</div><div className="v small-v">{planLabel(c.plan)}</div><p className="muted">{subscriptionLabel(c.subscriptionStatus)}{c.billingSource ? ` · vía ${c.billingSource}` : ''}</p></article>
          <article className="stat"><div className="k">Vencimiento</div><div className="v small-v">{formatDate(c.planExpiresAt)}</div><p className="muted">Activado {formatDate(c.planActivatedAt)}</p></article>
          <article className="stat"><div className="k">Último pago</div><div className="v small-v">{c.lastPaymentAt ? formatDate(c.lastPaymentAt) : '—'}</div><p className="muted">{c.lastPaymentAmount ? money(c.lastPaymentAmount) : ''} {c.lastPaymentSource}</p></article>
          <article className="stat"><div className="k">Dueño</div><div className="v small-v">{c.ownerEmail || '—'}</div><p className="muted">RUC {c.ruc || '—'}{c.isTestAccount ? ' · cuenta de prueba' : ''}</p></article>
        </section>
        {can(actor.role, 'billing:write') ? <BillingActions companyId={c.id} currentPlan={c.plan} />
          : <div className="card-wide"><p className="muted">Tu rol puede ver billing pero no gestionarlo (solo operaciones y superadmin).</p></div>}
        <h2 className="section-title">Historial de billing (billing_audit_log)</h2>
        <div className="timeline">{history.map((h) => (
          <article key={h.id} className="event"><div className="event-head"><strong>{h.category} · {h.action}</strong><span className="muted small">{formatDate(h.createdAt)}</span></div>
            <div className="muted small">{h.actorEmail}{h.amount ? ` · ${money(h.amount)}` : ''}{h.status ? ` · ${h.status}` : ''}</div>
            {h.reason ? <p className="pre">{h.reason}</p> : null}</article>))}
          {history.length === 0 ? <p className="muted">Sin operaciones de billing registradas para esta empresa.</p> : null}</div>
      </>}
    </AppShell>
  );
}
