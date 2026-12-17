import { AppShell } from '../app-shell';
import { requireActor } from '../require-actor';
import { collectAlerts } from '@/lib/alerts-data';
import { ALERT_SEVERITY_LABEL, alertSummary } from '@/lib/fase4';

export const dynamic = 'force-dynamic';

export default async function AlertasPage() {
  const { actor } = await requireActor('panel:view');
  const { alerts, degraded } = await collectAlerts().catch(() => ({ alerts: [], degraded: ['todas las fuentes'] }));
  const s = alertSummary(alerts);
  return (
    <AppShell actor={actor} active="/alertas" crumb="ContabFlow · Equipo / Alertas" title="Centro de alertas">
      <p className="muted">Alertas calculadas al vuelo desde los datos reales de Soporte, Billing, Legal, SRI y Auditoría. No se guarda estado: si el problema se resuelve, la alerta desaparece sola.</p>
      {degraded.length ? <div className="error" role="alert">Fuentes que no respondieron: {degraded.join(', ')}. Sus alertas pueden faltar.</div> : null}
      <section className="stats" aria-label="Resumen de alertas">
        <div className="stat"><div className="k">Críticas</div><div className="v">{s.critica}</div><p className="muted">Atender hoy</p></div>
        <div className="stat"><div className="k">Altas</div><div className="v">{s.alta}</div><p className="muted">Esta semana</p></div>
        <div className="stat"><div className="k">Medias</div><div className="v">{s.media}</div><p className="muted">En seguimiento</p></div>
        <div className="stat"><div className="k">Info</div><div className="v">{s.info}</div><p className="muted">Solo visibilidad</p></div>
      </section>
      {alerts.length === 0 ? <div className="success">Sin alertas activas. Todo en orden.</div> : (
        <div className="alert-list">
          {alerts.map((a) => (
            <a key={a.id} className={`alert-row sev-${a.severity}`} href={a.href}>
              <span className={`pill sev-${a.severity}`}>{ALERT_SEVERITY_LABEL[a.severity]}</span>
              <span className="alert-main"><strong>{a.title}</strong><span className="muted"> — {a.detail}</span></span>
              <strong className="alert-count">{a.count}</strong>
            </a>
          ))}
        </div>
      )}
      <p className="muted small">Resumen diario por correo: ruta protegida <span className="mono">/api/cron/alertas-resumen</span> lista pero sin activar; se programa en Vercel Cron con <span className="mono">CRON_SECRET</span> (ver README, Fase 4).</p>
    </AppShell>
  );
}
