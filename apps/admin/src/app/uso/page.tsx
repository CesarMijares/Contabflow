import { AppShell } from '../app-shell';
import { requireActor } from '../require-actor';
import { loadUsageReport } from '@/lib/uso-data';
import { MILESTONES, PERIODS, SEGMENTS, type Health, type Segment } from '@/lib/uso';
import { planLabel } from '@/lib/fase1';

export const dynamic = 'force-dynamic';

const SALUD_LABEL: Record<Health, string> = {
  activa: 'Activa', nueva: 'Nueva', en_riesgo: 'En riesgo', dormida: 'Dormida',
};
const SEGMENTO_LABEL: Record<Segment, string> = {
  todas: 'Todas', piloto: 'Piloto', prueba: 'En prueba', pagando: 'Pagando',
};

export default async function UsoPage({ searchParams }: {
  searchParams: Promise<{ periodo?: string; segmento?: string; salud?: string; q?: string }>;
}) {
  const { actor, allowed } = await requireActor('uso:view');
  const sp = await searchParams;
  const periodo = (PERIODS as readonly number[]).includes(Number(sp.periodo)) ? Number(sp.periodo) : 30;
  const segmento: Segment = (SEGMENTS as readonly string[]).includes(sp.segmento || '') ? (sp.segmento as Segment) : 'todas';
  let report: Awaited<ReturnType<typeof loadUsageReport>> | null = null;
  let error = '';
  if (allowed) {
    try { report = await loadUsageReport(periodo, segmento); }
    catch { error = 'No se pudo cargar la analítica de uso.'; }
  }
  const q = (sp.q || '').trim().toLowerCase();
  const filas = (report?.filas ?? []).filter((f) =>
    (!sp.salud || f.salud === sp.salud)
    && (!q || f.nombre.toLowerCase().includes(q) || (f.ownerEmail || '').toLowerCase().includes(q)));
  const k = report?.kpis;
  const csvHref = `/api/uso?periodo=${periodo}&segmento=${segmento}&formato=csv`;
  return (
    <AppShell actor={actor} active="/uso" crumb="ContabFlow · Equipo / Uso" title="Analítica de uso">
      {!allowed ? <div className="error">Tu rol ({actor.role}) no tiene permiso uso:view.</div> : <>
        <p className="muted">Activación, salud y retención de las empresas. Se registra el tipo de acción y el día; nunca montos, RUC ni contenido de comprobantes. Los registros diarios se borran a los 13 meses.</p>
        <form className="filters" method="get">
          <select name="periodo" defaultValue={String(periodo)} aria-label="Periodo">
            {PERIODS.map((p) => <option key={p} value={p}>Últimos {p} días</option>)}
          </select>
          <select name="segmento" defaultValue={segmento} aria-label="Segmento">
            {SEGMENTS.map((s) => <option key={s} value={s}>{SEGMENTO_LABEL[s]}</option>)}
          </select>
          <select name="salud" defaultValue={sp.salud || ''} aria-label="Salud">
            <option value="">Toda salud</option>
            <option value="en_riesgo">En riesgo</option>
            <option value="dormida">Dormidas</option>
            <option value="nueva">Nuevas</option>
            <option value="activa">Activas</option>
          </select>
          <input name="q" placeholder="Buscar empresa o correo…" defaultValue={sp.q || ''} aria-label="Buscar" />
          <button type="submit">Filtrar</button>
          <a className="button-link" href="/uso">Limpiar</a>
          <a className="button-link" href={csvHref}>Descargar CSV</a>
        </form>
        {error ? <div className="error" role="alert">{error}</div> : null}
        {report && k ? <>
          <section className="stats" aria-label="Indicadores de uso">
            <div className="stat"><div className="k">Empresas</div><div className="v">{k.total}</div><p className="muted">en el segmento elegido</p></div>
            <div className="stat"><div className="k">Activas (7 días)</div><div className="v">{k.activas7}</div><p className="muted">semana anterior: {k.activasSemanaAnterior}</p></div>
            <div className="stat"><div className="k">Tiempo al primer valor</div><div className="v">{k.medianaPrimerValor ?? '—'}{k.medianaPrimerValor !== null ? ' días' : ''}</div><p className="muted">mediana · {k.conPrimerValor} empresas ya llegaron</p></div>
            <div className="stat"><div className="k">En riesgo / dormidas</div><div className="v">{k.enRiesgo} / {k.dormidas}</div><p className="muted">7+ y 14+ días sin entrar</p></div>
            <div className="stat"><div className="k">Prueba → pago</div><div className="v">{k.pruebasPagadas}/{k.pruebasTerminadas}</div><p className="muted">empresas cuya prueba terminó en el periodo</p></div>
          </section>
          <div className="form-row">
            <div className="card-wide"><h2>Embudo de activación</h2>
              <p className="muted small">{report.embudo.creadas} empresas creadas en el periodo.</p>
              {report.embudo.creadas === 0 ? <p className="muted">No se crearon empresas en este periodo.</p>
                : report.embudo.steps.map((s) => (
                  <div key={s.key} className="bar-row"><span>{s.label}{report.embudo.mayorCaida === s.key ? ' · mayor caída' : ''}</span>
                    <div className="bar"><i style={{ width: `${s.pct}%` }} /></div>
                    <strong>{s.count}</strong><span className="muted small">{s.pct}%</span></div>))}
            </div>
            <div className="card-wide"><h2>Retención por cohorte</h2>
              <p className="muted small">% que volvió a entrar cada semana desde el alta.</p>
              <div className="table-wrap"><table className="table">
                <thead><tr><th>Semana de alta</th><th>Emp.</th><th>Sem. 1</th><th>Sem. 2</th><th>Sem. 3</th><th>Sem. 4</th></tr></thead>
                <tbody>{report.cohortes.map((c) => (
                  <tr key={c.semana}><td>{c.semana}</td><td>{c.empresas}</td>
                    {c.semanas.map((v, i) => <td key={i}>{v === null ? '—' : `${v}%`}</td>)}</tr>))}
                </tbody></table></div>
            </div>
          </div>
          <h2 className="section-title">Salud por empresa ({filas.length})</h2>
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Empresa</th><th>Plan</th><th>Origen</th><th>Último ingreso</th><th>Hitos</th><th>Acciones</th><th>Salud</th></tr></thead>
            <tbody>{filas.map((f) => (
              <tr key={f.companyId}>
                <td><a href={`/empresas/${f.companyId}`}><strong>{f.nombre}</strong></a>
                  <div className="muted small">{f.ownerEmail || 'Sin correo'} · creada {f.createdDay}</div>
                  {f.sugerencia ? <div className="muted small">{f.sugerencia}</div> : null}</td>
                <td>{planLabel(f.plan)}</td>
                <td>{f.origin || 'Registro directo'}</td>
                <td className="nowrap">{f.lastActiveDay || '—'}</td>
                <td>{f.hitos}/{MILESTONES.length - 1}</td>
                <td>{f.acciones}</td>
                <td><span className={`pill salud-${f.salud}`}>{SALUD_LABEL[f.salud]}</span>
                  <div className="muted small">{f.motivo}</div></td>
              </tr>))}
              {filas.length === 0 ? <tr><td colSpan={7} className="muted">No hay empresas en este filtro.</td></tr> : null}
            </tbody></table></div>
        </> : null}
      </>}
    </AppShell>
  );
}
