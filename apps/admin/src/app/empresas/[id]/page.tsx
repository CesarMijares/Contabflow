import { AppShell } from '../../app-shell';
import { requireActor } from '../../require-actor';
import { getCompany360 } from '@/lib/data';
import { billingHistory } from '@/lib/billing-data';
import { getCompanyLegal } from '@/lib/legal-data';
import { contractStatusLabel } from '@/lib/legal';
import { money } from '@/lib/fase2';
import { companyRoleLabel, formatDate, planLabel, priorityLabel, statusLabel, subscriptionLabel } from '@/lib/fase1';
import { can } from '@/lib/access';
import { ImpersonateForm } from './impersonate-form';
import { PlanMatrixForm } from './plan-matrix-form';
import { normalizePlanId, PLAN_CATALOG } from '@/lib/plan-matrix';

export const dynamic = 'force-dynamic';

export default async function EmpresaPage({ params }: { params: Promise<{ id: string }> }) {
  const { actor, allowed } = await requireActor('empresas:view');
  const { id } = await params;
  const detail = allowed ? await getCompany360(id).catch(() => null) : null;
  const c = detail?.company;
  const billing = detail ? await billingHistory(id).catch(() => []) : [];
  const legal = detail ? await getCompanyLegal(id).catch(() => null) : null;
  return (
    <AppShell actor={actor} active="/empresas" crumb="ContabFlow · Equipo / Empresas / Ficha" title={c ? c.name : 'Empresa'}>
      {!allowed ? <div className="error">Tu rol no tiene permiso empresas:view.</div>
      : !detail || !c ? <div className="error">Empresa no encontrada.</div> : <>
        <p><a href="/empresas">← Volver a empresas</a></p>
        <section className="stats">
          <article className="stat"><div className="k">Plan</div><div className="v small-v">{planLabel(c.plan)}</div><p className="muted">{subscriptionLabel(c.subscriptionStatus)}{c.billingSource ? ` · vía ${c.billingSource}` : ''}</p></article>
          <article className="stat"><div className="k">Vencimiento del plan</div><div className="v small-v">{formatDate(c.planExpiresAt)}</div><p className="muted">Activado {formatDate(c.planActivatedAt)}</p></article>
          <article className="stat"><div className="k">Usuarios</div><div className="v">{detail.members.length}</div><p className="muted">Dueño: {c.ownerEmail || '—'}</p></article>
          <article className="stat"><div className="k">Tickets abiertos</div><div className="v">{detail.openTickets}</div><p className="muted">{detail.tickets.length} en total</p></article>
        </section>
        <div className="card-wide"><h2>Datos de la empresa</h2>
          <dl className="dl">
            <div><dt>Razón social</dt><dd>{c.legalName || '—'}</dd></div>
            <div><dt>RUC</dt><dd>{c.ruc || '—'}</dd></div>
            <div><dt>Estado</dt><dd>{c.status}{c.isTestAccount ? ' · cuenta de prueba' : ''}</dd></div>
            <div><dt>País / moneda</dt><dd>{c.country || '—'} / {c.currency || '—'}</dd></div>
            <div><dt>Alta</dt><dd>{formatDate(c.createdAt)}</dd></div>
            <div><dt>Última actualización</dt><dd>{formatDate(c.updatedAt)}</dd></div>
          </dl>
          <p className="muted small">Operación SRI y Billing están activos en sus módulos.</p>
        </div>
        <h2 className="section-title">Matriz del plan</h2>
        <div className="card-wide">
          <dl className="dl">
            <div><dt>Plan contratado</dt><dd>{planLabel(c.plan)} · {subscriptionLabel(c.subscriptionStatus)}</dd></div>
            <div><dt>Vigencia</dt><dd>{formatDate(c.planActivatedAt)} → {formatDate(c.planExpiresAt)}</dd></div>
            <div><dt>Usuarios de la empresa</dt><dd>{detail.members.length} de {PLAN_CATALOG[normalizePlanId(c.plan)].userLimit} del plan</dd></div>
            <div><dt>Empresas del dueño</dt><dd>{c.ownerCompanyCount ?? '—'}{PLAN_CATALOG[normalizePlanId(c.plan)].companyLimit ? ` de ${PLAN_CATALOG[normalizePlanId(c.plan)].companyLimit} del plan` : ' (plan sin límite)'}</dd></div>
          </dl>
          <p className="muted small">La prueba vigente accede a los módulos como Profesional. Encender un módulo por encima del plan es una cortesía; apagarlo lo bloquea aunque el plan lo incluya.</p>
          <PlanMatrixForm companyId={c.id} plan={c.plan} moduleOverrides={c.moduleOverrides} canWrite={can(actor.role, 'billing:write')} />
        </div>
        <h2 className="section-title">Vista de soporte (solo lectura)</h2>
        {can(actor.role, 'impersonacion:use') ? <>
          <p className="muted">Ver los datos clave de la empresa como soporte, sin poder editar nada como el cliente. Sesión de 30 minutos, con motivo y bitácora.</p>
          <ImpersonateForm companyId={c.id} />
        </> : <p className="muted">Tu rol no puede usar la vista de soporte.</p>}
        <h2 className="section-title">Operación SRI</h2>
        <p><a href={`/sri/${c.id}`}>Ver comprobantes con problema, certificado y acciones SRI →</a></p>
        <h2 className="section-title">Billing</h2>
        <p><a href={`/billing/${c.id}`}>Gestionar plan, extensión, cortesía o reembolso →</a></p>
        <div className="timeline">{billing.map((h) => (
          <article key={h.id} className="event"><div className="event-head"><strong>{h.category} · {h.action}</strong><span className="muted small">{formatDate(h.createdAt)}</span></div>
          <div className="muted small">{h.actorEmail}{h.amount ? ` · ${money(h.amount)}` : ''}{h.status ? ` · ${h.status}` : ''}</div>
          {h.reason ? <p className="pre">{h.reason}</p> : null}</article>))}
          {billing.length === 0 ? <p className="muted">Sin operaciones de billing registradas.</p> : null}</div>
        <h2 className="section-title">Legal</h2>
        <p><a href={`/legal/${c.id}`}>Gestionar contrato y adendas →</a></p>
        {legal?.contract ? <div className="timeline"><article className="event">
          <div className="event-head"><strong>{legal.contract.title}</strong><span className="muted small">{contractStatusLabel(legal.status)}</span></div>
          <div className="muted small">Vigencia {formatDate(legal.contract.startsAt)} → {formatDate(legal.contract.endsAt)} · {legal.contract.templateVersion}</div>
          {legal.contract.acceptance ? <p className="pre">Aceptado por {legal.contract.acceptance.name} ({legal.contract.acceptance.email}) el {formatDate(legal.contract.acceptance.acceptedAt)} vía {legal.contract.acceptance.channel}.</p>
            : <p className="pre">Sin aceptación registrada todavía.</p>}
          {legal.addenda.length ? <p className="muted small">{legal.addenda.length} adenda(s): {legal.addenda.map((a) => `${a.title} (${contractStatusLabel(a.status)})`).join(' · ')}</p> : null}
        </article></div> : <p className="muted">Sin contrato registrado. Genera el primero desde el módulo Legal.</p>}
        <h2 className="section-title">Usuarios y roles</h2>
        <div className="table-wrap"><table className="table"><thead><tr><th>Usuario</th><th>Correo</th><th>Rol</th><th>Estado</th><th>Desde</th></tr></thead>
          <tbody>{detail.members.map((m) => <tr key={m.uid}><td><strong>{m.name}</strong></td><td>{m.email || '—'}</td><td>{companyRoleLabel(m.role)}</td><td>{m.status || '—'}</td><td className="nowrap">{formatDate(m.joinedAt)}</td></tr>)}
          {detail.members.length === 0 ? <tr><td colSpan={5} className="muted">Sin usuarios registrados.</td></tr> : null}</tbody></table></div>
        <h2 className="section-title">Tickets de soporte</h2>
        <div className="table-wrap"><table className="table"><thead><tr><th>Ticket</th><th>Asunto</th><th>Prioridad</th><th>Estado</th><th>Creado</th></tr></thead>
          <tbody>{detail.tickets.map((t) => <tr key={t.id}><td><a href={`/soporte/${t.id}`}><strong>{t.number}</strong></a></td><td>{t.subject}</td><td>{priorityLabel(t.priority)}</td><td>{statusLabel(t.status)}</td><td className="nowrap">{formatDate(t.createdAt)}</td></tr>)}
          {detail.tickets.length === 0 ? <tr><td colSpan={5} className="muted">Esta empresa no tiene tickets.</td></tr> : null}</tbody></table></div>
        <h2 className="section-title">Actividad reciente (auditoría de la empresa)</h2>
        <div className="timeline">{detail.activity.map((a) => (
          <article key={a.id} className="event"><div className="event-head"><strong>{a.title}</strong><span className="muted small">{formatDate(a.createdAt)}</span></div>
          <div className="muted small">{a.type} · {a.createdByEmail}</div><p className="pre">{a.description}</p></article>))}
          {detail.activity.length === 0 ? <p className="muted">Sin actividad registrada.</p> : null}</div>
      </>}
    </AppShell>
  );
}
