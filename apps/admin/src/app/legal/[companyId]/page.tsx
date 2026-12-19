import { AppShell } from '../../app-shell';
import { requireActor } from '../../require-actor';
import { can } from '@/lib/access';
import { getCompany360 } from '@/lib/data';
import { getCompanyLegal } from '@/lib/legal-data';
import { contractStatusLabel, type LegalDoc } from '@/lib/legal';
import { formatDate, planLabel } from '@/lib/fase1';
import { money } from '@/lib/fase2';
import { LegalActions } from './legal-actions';

export const dynamic = 'force-dynamic';

function Evidence({ d }: { d: LegalDoc }) {
  if (!d.acceptance) return <p className="muted small">Sin aceptación registrada{d.sentAt ? ` · enviado ${formatDate(d.sentAt)} a ${d.sentTo}` : ''}.</p>;
  const a = d.acceptance;
  return <dl className="dl">
    <div><dt>Aceptó</dt><dd>{a.name} · {a.email}</dd></div>
    <div><dt>Fecha (servidor)</dt><dd>{formatDate(a.acceptedAt)}</dd></div>
    <div><dt>Canal</dt><dd>{a.channel}</dd></div>
    <div><dt>IP / navegador</dt><dd>{a.ip || 'registro interno (sin IP del cliente)'}</dd></div>
    {a.recordedByEmail ? <div><dt>Registrado por</dt><dd>{a.recordedByEmail}</dd></div> : null}
    <div><dt>Hash del texto</dt><dd className="mono">{d.hash.slice(0, 16)}…</dd></div>
  </dl>;
}

export default async function LegalCompanyPage({ params }: { params: Promise<{ companyId: string }> }) {
  const { actor, allowed } = await requireActor('legal:view');
  const { companyId } = await params;
  const detail = allowed ? await getCompany360(companyId).catch(() => null) : null;
  const legal = allowed && detail ? await getCompanyLegal(companyId).catch(() => null) : null;
  const c = detail?.company;
  return (
    <AppShell actor={actor} active="/legal" crumb="ContabFlow · Equipo / Legal / Empresa" title={c ? `Legal · ${c.name}` : 'Legal'}>
      {!allowed ? <div className="error">Tu rol no tiene permiso legal:view.</div>
      : !detail || !c || !legal ? <div className="error">Empresa no encontrada.</div> : <>
        <p><a href="/legal">← Volver a Legal</a> · <a href={`/empresas/${c.id}`}>Ficha 360°</a></p>
        <section className="stats">
          <article className="stat"><div className="k">Estado del contrato</div><div className="v small-v">{contractStatusLabel(legal.status)}</div>
            <p className="muted">{legal.contract ? legal.contract.templateVersion : 'Genera el primer contrato abajo.'}</p></article>
          <article className="stat"><div className="k">Plan</div><div className="v small-v">{planLabel(c.plan)}</div><p className="muted">Vence {formatDate(c.planExpiresAt)}</p></article>
          <article className="stat"><div className="k">Documentos</div><div className="v">{legal.documents.length}</div><p className="muted">{legal.addenda.length} adenda(s)</p></article>
        </section>
        {legal.documents.map((d) => (
          <div key={d.id} className="card-wide">
            <div className="event-head"><h2>{d.kind === 'addendum' ? 'Adenda' : 'Contrato'}: {d.title}</h2>
              <span className={`pill legal-${d.status}`}>{contractStatusLabel(d.status)}</span></div>
            <p className="muted small">{planLabel(d.plan)}{d.price ? ` · ${money(d.price)}/mes` : ''} · vigencia {formatDate(d.startsAt)} → {formatDate(d.endsAt)} · plantilla {d.templateVersion} · hash <span className="mono">{d.hash.slice(0, 16)}…</span></p>
            {d.reason ? <p className="muted small">Motivo: {d.reason}</p> : null}
            <Evidence d={d} />
            <p><a href={`/legal/contrato/${d.id}`}>Ver snapshot / imprimir →</a></p>
          </div>
        ))}
        {legal.documents.length === 0 ? <p className="muted">Esta empresa aún no tiene contrato ni adendas. No hay aceptaciones previas registradas en la plataforma.</p> : null}
        <LegalActions companyId={c.id} ownerEmail={c.ownerEmail} canManage={can(actor.role, 'legal:manage')}
          documents={legal.documents.map((d) => ({ id: d.id, title: d.title, kind: d.kind, status: d.status }))} />
      </>}
    </AppShell>
  );
}
