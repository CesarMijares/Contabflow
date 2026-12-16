import { AppShell } from '../../app-shell';
import { requireActor } from '../../require-actor';
import { can } from '@/lib/access';
import { sriCompanyDetail } from '@/lib/sri-data';
import { canRetrySri, CERT_STATUS_LABEL, SRI_CLASS_LABEL, SRI_COLLECTION_LABEL } from '@/lib/fase3';
import { formatDate, planLabel } from '@/lib/fase1';
import { money } from '@/lib/fase2';
import { SriActions } from './sri-actions';

export const dynamic = 'force-dynamic';
export default async function SriCompanyPage({ params }: { params: Promise<{ companyId: string }> }) {
  const { actor, allowed } = await requireActor('sri:view');
  const { companyId } = await params;
  const detail = allowed ? await sriCompanyDetail(companyId).catch(() => null) : null;
  const canAct = can(actor.role, 'sri:retry');
  return (
    <AppShell actor={actor} active="/sri" crumb="ContabFlow · Equipo / Operación SRI / Empresa" title={detail ? detail.company.name : 'Operación SRI'}>
      {!allowed ? <div className="error">Tu rol ({actor.role}) no tiene permiso sri:view.</div>
      : !detail ? <div className="error">Empresa no encontrada.</div> : <>
        <p><a href="/sri">← Volver a Operación SRI</a> · <a href={`/empresas/${companyId}`}>Ficha 360°</a></p>
        <section className="stats">
          <article className="stat"><div className="k">Plan</div><div className="v small-v">{planLabel(detail.company.plan)}</div><p className="muted">{detail.company.ruc || 'Sin RUC'}{detail.company.isTestAccount ? ' · cuenta de prueba' : ''}</p></article>
          <article className="stat"><div className="k">Certificado de firma</div><div className="v small-v">{CERT_STATUS_LABEL[detail.cert.status]}</div>
            <p className="muted">{detail.cert.nombre || 'Sin archivo'}{detail.cert.vigencia ? ` · vence ${formatDate(detail.cert.vigencia)}` : ''}{detail.cert.propietario ? ` · ${detail.cert.propietario}` : ''}</p></article>
          <article className="stat"><div className="k">Con problema</div><div className="v">{detail.problems.length}</div><p className="muted">de {detail.totalDocs} comprobantes leídos</p></article>
          <article className="stat"><div className="k">Autorizados</div><div className="v">{detail.autorizados}</div><p className="muted">en la muestra leída (200 por tipo)</p></article>
        </section>
        <h2 className="section-title">Comprobantes con problema SRI</h2>
        {!canAct ? <p className="muted">Tu rol puede ver, pero no ejecutar acciones SRI (solo operaciones y superadmin).</p> : null}
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Comprobante</th><th>Fecha</th><th>Total</th><th>Estado SRI</th><th>Reintentos</th>{canAct ? <th>Acción con motivo</th> : null}</tr></thead>
          <tbody>{detail.problems.map((d) => (
            <tr key={`${d.collection}-${d.id}`}>
              <td><strong>{SRI_COLLECTION_LABEL[d.collection]} {d.numero}</strong>
                {d.clienteNombre ? <div className="muted small">{d.clienteNombre}</div> : null}
                {d.requiereRevision ? <div><span className="pill sla-overdue">Requiere revisión</span></div> : null}</td>
              <td className="nowrap">{d.fechaEmision ? formatDate(d.fechaEmision) : '—'}</td>
              <td>{money(d.total)}</td>
              <td><span className={`pill sri-${d.clase}`}>{d.estadoSRI}</span><div className="muted small">{SRI_CLASS_LABEL[d.clase]}</div></td>
              <td>{d.intentos}{d.proximoReintento ? <div className="muted small">próximo {formatDate(d.proximoReintento)}</div> : null}</td>
              {canAct ? <td><SriActions companyId={companyId} collection={d.collection} docId={d.id} canRetry={canRetrySri(d.estadoSRI)} /></td> : null}
            </tr>))}
            {detail.problems.length === 0 ? <tr><td colSpan={canAct ? 6 : 5} className="muted">Sin comprobantes con problema en la muestra leída. 🎉</td></tr> : null}
          </tbody></table></div>
        <p className="muted small">«Reintentar envío» adelanta la cola automática del SRI: se reenvía el mismo XML firmado con la misma clave de acceso, sin consumir otro secuencial. «Solicitar revisión» registra la solicitud, avisa a la empresa y deja bitácora; no modifica el comprobante.</p>
      </>}
    </AppShell>
  );
}
