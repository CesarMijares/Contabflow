import { AppShell } from '../app-shell';
import { requireActor } from '../require-actor';
import { money } from '@/lib/fase2';
import { RUTA_ENDPOINTS, etiquetaTipo, filtrarOperaciones, kpisRuta } from '@/lib/ruta-api';
import { listRutaCargas, listRutaCierres, listRutaOperaciones } from '@/lib/ruta-data';
import { listCompanies } from '@/lib/data';
import { esEmpresaPrueba } from '@/lib/ruta-probador';
import { ProbadorForm } from './probador-form';
import { DemoForm } from './demo-form';
import { DemoUsuarioForm } from './demo-usuario-form';
import { esEmpresaDemo } from '@/lib/ruta-demo';

export const dynamic = 'force-dynamic';

const hoyEcuador = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

export default async function RutaApiPage({ searchParams }: {
  searchParams: Promise<{ filtro?: string; q?: string; op?: string }>;
}) {
  const { actor, allowed } = await requireActor('ruta:view');
  const sp = await searchParams;
  const hoy = hoyEcuador();
  let ops: Awaited<ReturnType<typeof listRutaOperaciones>> = [];
  let cargas: Awaited<ReturnType<typeof listRutaCargas>> = [];
  let cierres: Awaited<ReturnType<typeof listRutaCierres>> = [];
  let error = '';
  let empresasPrueba: Array<{ id: string; name: string; plan: string }> = [];
  let empresaDemo: { id: string; plan: string } | null = null;
  if (allowed) {
    try {
      const [o, c, ci, companies] = await Promise.all([
        listRutaOperaciones(), listRutaCargas(hoy), listRutaCierres(hoy), listCompanies(300),
      ]);
      ops = o; cargas = c; cierres = ci;
      empresasPrueba = companies
        .filter((e) => esEmpresaPrueba(e.name))
        .map((e) => ({ id: e.id, name: e.name, plan: e.plan }));
      const demo = companies.find((e) => esEmpresaDemo(e.name));
      empresaDemo = demo ? { id: demo.id, plan: demo.plan } : null;
    } catch { error = 'No se pudo cargar el panel de la API de ruta.'; }
  }
  const filtro = sp.filtro || 'todos';
  const filtradas = filtrarOperaciones(ops, filtro, sp.q || '');
  const kpis = kpisRuta(ops, hoy);
  const detalle = sp.op ? ops.find((o) => o.id === sp.op) : undefined;

  return (
    <AppShell actor={actor} active="/ruta-api" crumb="ContabFlow · Equipo / Ruta Mayorista" title="Panel API · Ruta Mayorista">
      {!allowed ? <div className="error">Tu rol ({actor.role}) no tiene permiso ruta:view. Este panel es solo para el superadmin.</div> : <>
        <p className="muted">Ventas, cobros y sincronización desde el teléfono en ruta. La deuda vive en la factura de ContabFlow; aquí se ve qué entró, qué quedó en cola, qué error hubo y qué duplicado se bloqueó.</p>
        {error ? <div className="error" role="alert">{error}</div> : null}
        <div className="stats">
          <div className="stat"><div className="k">Ventas hoy</div><div className="v">{kpis.ventasHoy}</div><p className="muted">{money(kpis.montoVentasHoy)}</p></div>
          <div className="stat"><div className="k">Cobros hoy</div><div className="v">{money(kpis.cobrosHoy)}</div><p className="muted">abonos registrados</p></div>
          <div className="stat"><div className="k">Por sincronizar</div><div className="v">{kpis.pendientes}</div><p className="muted">operaciones en proceso</p></div>
          <div className="stat"><div className="k">Errores</div><div className="v">{kpis.errores}</div><p className="muted">{kpis.duplicadosBloqueados} duplicado(s) bloqueado(s) por UUID</p></div>
        </div>

        <ProbadorForm empresas={empresasPrueba} />
        <DemoForm empresaDemo={empresaDemo} />
        <DemoUsuarioForm empresaDemo={empresaDemo} />

        <h2 className="section-title">Operaciones recientes</h2>
        <form className="filters" method="get">
          <input name="q" placeholder="Buscar cliente, empresa, correo o UUID…" defaultValue={sp.q || ''} aria-label="Buscar" />
          <select name="filtro" defaultValue={filtro} aria-label="Filtro">
            <option value="todos">Todos</option>
            <option value="venta">Ventas</option>
            <option value="abono">Abonos</option>
            <option value="pendiente">Pendientes / errores</option>
            <option value="duplicada">Duplicados bloqueados</option>
          </select>
          <button type="submit">Filtrar</button><a className="button-link" href="/ruta-api">Limpiar</a>
        </form>
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Fecha</th><th>Operación</th><th>Empresa / cliente</th><th>Monto</th><th>Estado</th></tr></thead>
          <tbody>{filtradas.map((op) => (
            <tr key={`${op.companyId}-${op.id}`}>
              <td className="nowrap">{op.fecha}<div className="muted small">{op.email}</div></td>
              <td><a href={`/ruta-api?op=${encodeURIComponent(op.id)}`}><strong>{etiquetaTipo(op.tipo)}</strong></a>
                <div className="muted small mono">{op.id.slice(0, 8)}…</div></td>
              <td>{op.companyName}
                <div className="muted small">{String(op.detalle.clienteNombre || op.detalle.concepto || op.detalle.nombre || '')}</div></td>
              <td>{money(op.monto)}</td>
              <td><span className="pill">{op.estado}</span>
                {op.intentosDuplicados > 0 ? <div className="muted small">{op.intentosDuplicados} reintento(s) duplicado(s) bloqueado(s)</div> : null}
                {op.error ? <div className="muted small">{op.error}</div> : null}</td>
            </tr>))}
            {filtradas.length === 0 ? <tr><td colSpan={5} className="muted">Todavía no hay operaciones de ruta registradas{ops.length ? ' para este filtro' : ''}.</td></tr> : null}
          </tbody></table></div>

        {detalle ? <div className="card">
          <h2 className="section-title">Detalle · {etiquetaTipo(detalle.tipo)} <span className="mono small">{detalle.id}</span></h2>
          <pre className="mono small" style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify({ detalle: detalle.detalle, resultado: detalle.resultado, estado: detalle.estado, error: detalle.error || undefined }, null, 2)}</pre>
        </div> : null}

        <h2 className="section-title">Carga del día · {hoy}</h2>
        {cargas.length === 0 ? <p className="muted">Sin carga registrada hoy.</p> : cargas.map((carga) => (
          <div className="card" key={carga.id}>
            <strong>{carga.email || carga.id}</strong>
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Producto</th><th>Cargado</th><th>Vendido</th><th>Consumo</th><th>Merma</th><th>Restante</th></tr></thead>
              <tbody>{carga.items.map((i) => (
                <tr key={i.productoId}><td>{i.nombre || i.productoId}</td><td>{i.cargado}</td><td>{i.vendido}</td><td>{i.consumo}</td><td>{i.merma}</td><td>{i.restante}</td></tr>
              ))}</tbody></table></div>
          </div>
        ))}

        <h2 className="section-title">Cierre de hoy</h2>
        {cierres.length === 0 ? <p className="muted">Sin cierre registrado hoy.</p> : (
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Persona</th><th>Ventas</th><th>Abonos</th><th>Gastos</th><th>Efectivo esperado</th><th>Contado</th><th>Diferencia</th></tr></thead>
            <tbody>{cierres.map((c) => (
              <tr key={c.id}><td>{c.email || c.id}</td><td>{money(c.ventas)}</td><td>{money(c.abonos)}</td>
                <td>{money(c.gastos)}</td><td>{money(c.efectivoEsperado)}</td>
                <td>{c.efectivoContado === null ? '—' : money(c.efectivoContado)}</td>
                <td>{c.diferencia === null ? '—' : money(c.diferencia)}</td></tr>
            ))}</tbody></table></div>
        )}

        <h2 className="section-title">Endpoints de la API</h2>
        <div className="card">
          <p className="muted">Autenticación Bearer de Firebase + rol de empresa y plan Básico o superior, validados en servidor. Escrituras con <span className="mono">operacion_uuid</span> idempotente.</p>
          <ul>{RUTA_ENDPOINTS.map((e) => <li key={e} className="mono small">{e}</li>)}</ul>
        </div>
      </>}
    </AppShell>
  );
}
