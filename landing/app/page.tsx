import { APP_URL, CtaBand, PublicShell } from './_components/site';

const modules = [
  {
    icon: '01',
    title: 'Contabilidad automatica',
    text: 'Asientos, libro diario, mayor, balances y reportes conectados con las operaciones reales.',
  },
  {
    icon: '02',
    title: 'Compras, ventas e inventario',
    text: 'Registra documentos, controla stock, proveedores, clientes y movimientos financieros sin duplicar trabajo.',
  },
  {
    icon: '03',
    title: 'Tributacion Ecuador',
    text: 'Formulario 104, Formulario 102, trazabilidad documental y preparacion tributaria desde la contabilidad.',
  },
];

export default function HomePage() {
  return (
    <PublicShell>
      <main>
        <section className="hero">
          <div className="hero-inner">
            <span className="eyebrow">SaaS contable para empresas en Ecuador</span>
            <h1>Contabilidad automatica para operar con claridad.</h1>
            <p>
              ContabFlow conecta compras, ventas, inventario, cuentas por pagar, cuentas por cobrar, impuestos y reportes en un solo sistema.
            </p>
            <div className="hero-actions">
              <a className="btn btn-primary" href={`${APP_URL}/pricing`}>
                Ver planes
              </a>
              <a className="btn btn-secondary" href="#modulos">
                Conocer modulos
              </a>
            </div>
          </div>
          <div className="hero-strip" aria-label="Indicadores principales">
            <span>Asientos automaticos</span>
            <span>IVA mensual</span>
            <span>Inventario conectado</span>
            <span>Scanner local</span>
          </div>
        </section>

        <section id="modulos" className="section">
          <div className="section-title">
            <h2>El sistema trabaja desde el documento hasta el reporte.</h2>
            <p>
              Cada modulo mantiene la trazabilidad del dato contable para que la informacion no quede aislada en formularios separados.
            </p>
          </div>
          <div className="grid-3">
            {modules.map((module) => (
              <article className="card" key={module.title}>
                <div className="card-icon">{module.icon}</div>
                <h3>{module.title}</h3>
                <p>{module.text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="band">
          <div className="section split">
            <div>
              <div className="section-title">
                <h2>Menos captura manual, mas trazabilidad.</h2>
                <p>
                  ContabFlow registra documentos, adjuntos e imagenes escaneadas, y prepara el impacto contable y tributario desde el flujo operativo.
                </p>
              </div>
              <ul className="check-list">
                <li>
                  <span className="check">✓</span>
                  Compras con OCR, imagen de factura y asiento automatico.
                </li>
                <li>
                  <span className="check">✓</span>
                  Cuentas por pagar y cobrar conectadas a asientos.
                </li>
                <li>
                  <span className="check">✓</span>
                  Reportes contables listos para revision y auditoria.
                </li>
              </ul>
            </div>
            <div className="visual-panel" aria-label="Panel contable con reportes" />
          </div>
        </section>

        <section className="section">
          <div className="section-title">
            <h2>Preparado para crecer por etapas.</h2>
            <p>
              Empieza con control operativo y escala hacia automatizacion tributaria, billing, seguridad, backup, scanner local y reportes avanzados.
            </p>
          </div>
          <div className="grid-3">
            <article className="card">
              <h3>Operaciones</h3>
              <p>Clientes, proveedores, inventario, facturacion, compras, pagos y cobros.</p>
            </article>
            <article className="card">
              <h3>Gobernanza</h3>
              <p>Roles, planes, auditoria, sesiones activas, backups y restauracion controlada.</p>
            </article>
            <article className="card">
              <h3>Tributos</h3>
              <p>Declaraciones, trazabilidad por documento y soporte para procesos SRI.</p>
            </article>
          </div>
        </section>

        <CtaBand />
      </main>
    </PublicShell>
  );
}
