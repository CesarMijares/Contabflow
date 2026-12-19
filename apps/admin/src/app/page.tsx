import { AppShell } from './app-shell';
import { requireActor } from './require-actor';
import { collectAlerts } from '@/lib/alerts-data';
import { ALERT_SEVERITY_LABEL } from '@/lib/fase4';
import { daysUntil, money, PLAN_PRICES } from '@/lib/fase2';
import { formatDate, planLabel } from '@/lib/fase1';

export const dynamic = 'force-dynamic';
export default async function HomePage() {
  const { actor } = await requireActor('panel:view');
  const collected = await collectAlerts().catch(() => null);
  const s = collected?.stats ?? null;
  const legal = collected?.legal ?? null;
  const sri = collected?.sri ?? null;
  const alerts = collected?.alerts ?? [];
  const error = s ? '' : 'No se pudieron cargar las métricas en este momento.';
  const maxPlan = s ? Math.max(1, ...Object.values(s.byPlan)) : 1;
  return (
    <AppShell actor={actor} active="/" crumb="ContabFlow · Equipo / Panel general" title={`Hola, ${actor.email}`}>
      <p className="muted">Panel del negocio, billing con motivo registrado, soporte, empresas, Legal, Operación SRI y auditoría encadenada.</p>
      {error ? <div className="error" role="alert">{error}</div> : null}
      {alerts.length ? <section aria-label="Alertas activas">
        <h2 className="section-title">Alertas activas <a className="muted small" href="/alertas">ver centro de alertas →</a></h2>
        <div className="alert-list">
          {alerts.slice(0, 5).map((a) => (
            <a key={a.id} className={`alert-row sev-${a.severity}`} href={a.href}>
              <span className={`pill sev-${a.severity}`}>{ALERT_SEVERITY_LABEL[a.severity]}</span>
              <span className="alert-main"><strong>{a.title}</strong><span className="muted"> — {a.detail}</span></span>
              <strong className="alert-count">{a.count}</strong>
            </a>))}
        </div>
      </section> : null}
      {s ? <>
        <section className="stats" aria-label="Métricas del negocio">
          <a className="stat stat-link" href="/billing"><div className="k">MRR estimado</div><div className="v">{money(s.mrr.total)}</div><p className="muted">{s.mrr.payingCompanies} empresas pagando · sin pruebas ni cortesías</p></a>
          <a className="stat stat-link" href="/empresas"><div className="k">Empresas</div><div className="v">{s.totalCompanies}</div><p className="muted">{s.byPlan.trial} en prueba · {s.byPlan.basic + s.byPlan.pro + s.byPlan.enterprise} en plan pago</p></a>
          <a className="stat stat-link" href="/billing?status=overdue"><div className="k">Cobros vencidos</div><div className="v">{s.overdue.length}</div><p className="muted">Pago vencido o plan pago expirado</p></a>
          <a className="stat stat-link" href="/soporte"><div className="k">Tickets abiertos</div><div className="v">{s.openTickets}</div><p className="muted">{s.unanswered} sin respuesta · {s.slaOverdue} con SLA vencido</p></a>
          {sri ? <a className="stat stat-link" href="/sri?filtro=problemas"><div className="k">Problemas SRI</div><div className="v">{sri.rechazados + sri.pendientes + sri.errores}</div><p className="muted">{sri.rechazados} rechazados · {sri.pendientes} pendientes · {sri.certAlerta} certificados en alerta</p></a> : null}
          {legal ? <a className="stat stat-link" href="/legal?status=alert"><div className="k">Pagas sin contrato</div><div className="v">{legal.alerts}</div><p className="muted">{legal.accepted} con contrato aceptado · {legal.expiring} por vencer</p></a> : null}
        </section>
        <div className="form-row">
          <div className="card-wide"><h2>Empresas por plan</h2>
            {Object.entries(s.byPlan).map(([plan, count]) => (
              <div key={plan} className="bar-row"><span>{planLabel(plan)}</span>
                <div className="bar"><i style={{ width: `${Math.round((count / maxPlan) * 100)}%` }} /></div>
                <strong>{count}</strong><span className="muted small">{PLAN_PRICES[plan] ? `${money(PLAN_PRICES[plan])}/mes` : ''}</span></div>))}
            <p className="muted small">MRR = planes pagos activos y vigentes × precio de lista. Es estimado: no descuenta descuentos ni cobros de pasarela no conciliados.</p>
          </div>
          <div className="card-wide"><h2>Pruebas por vencer (7 días)</h2>
            {s.trialsSoon.map((c) => <p key={c.id}><a href={`/billing/${c.id}`}><strong>{c.name}</strong></a> <span className="muted">vence en {daysUntil(c.planExpiresAt)}d · {formatDate(c.planExpiresAt)}</span></p>)}
            {s.trialsSoon.length === 0 ? <p className="muted">Ninguna prueba vence esta semana.</p> : null}
          </div>
        </div>
        <div className="form-row">
          <div className="card-wide"><h2>Cobros vencidos / por cobrar</h2>
            {s.overdue.slice(0, 8).map((c) => <p key={c.id}><a href={`/billing/${c.id}`}><strong>{c.name}</strong></a> <span className="muted">{planLabel(c.plan)} · venció {formatDate(c.planExpiresAt)}</span></p>)}
            {s.overdue.length === 0 ? <p className="muted">Sin cobros vencidos.</p> : null}
          </div>
          <div className="card-wide"><h2>Altas recientes</h2>
            {s.recent.map((c) => <p key={c.id}><a href={`/empresas/${c.id}`}><strong>{c.name}</strong></a> <span className="muted">{planLabel(c.plan)} · {formatDate(c.createdAt)}</span></p>)}
            {s.recent.length === 0 ? <p className="muted">Sin altas registradas.</p> : null}
          </div>
        </div>
      </> : null}
      <h2 className="section-title">Módulos del equipo</h2>
      <section className="grid">
        <a className="module module-link" href="/soporte"><div className="head"><div className="icon">✉</div><div className="phase">Fase 1 · Activo</div></div><h2>Soporte</h2><p className="muted">Tickets con SLA, trazabilidad y respuesta al cliente.</p></a>
        <a className="module module-link" href="/empresas"><div className="head"><div className="icon">▤</div><div className="phase">Fase 1 · Activo</div></div><h2>Empresas y clientes</h2><p className="muted">Buscador y ficha 360° con historial de billing.</p></a>
        <a className="module module-link" href="/billing"><div className="head"><div className="icon">◈</div><div className="phase">Fase 2 · Activo</div></div><h2>Billing</h2><p className="muted">Planes, extensiones, cortesías y reembolsos con motivo registrado.</p></a>
        <a className="module module-link" href="/legal"><div className="head"><div className="icon">§</div><div className="phase">Activo</div></div><h2>Legal</h2><p className="muted">Contratos con clientes, evidencia de aceptación y adendas.</p></a>
        <a className="module module-link" href="/sri"><div className="head"><div className="icon">✓</div><div className="phase">Fase 3 · Activo</div></div><h2>Operación SRI</h2><p className="muted">Rechazos, reintentos en cola, certificados e impersonación solo lectura.</p></a>
        <a className="module module-link" href="/alertas"><div className="head"><div className="icon">⚠</div><div className="phase">Fase 4 · Activo</div></div><h2>Alertas</h2><p className="muted">SLA, cobros, contratos, SRI y accesos denegados en un solo centro.</p></a>
        <a className="module module-link" href="/uso"><div className="head"><div className="icon">◔</div><div className="phase">Activo</div></div><h2>Uso</h2><p className="muted">Activación, salud y retención de las empresas, con CSV.</p></a>
        <a className="module module-link" href="/cuentas-canceladas"><div className="head"><div className="icon">✕</div><div className="phase">Activo</div></div><h2>Cuentas canceladas</h2><p className="muted">Borrado de datos al vencerse el plazo, con motivo y confirmación.</p></a>
        <a className="module module-link" href="/auditoria"><div className="head"><div className="icon">☰</div><div className="phase">Fase 4 · Activo</div></div><h2>Auditoría</h2><p className="muted">Bitácora con cadena de hashes y verificador de integridad.</p></a>
      </section>
    </AppShell>
  );
}
