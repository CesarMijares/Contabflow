import type { Metadata } from 'next';
import { CtaBand, PublicShell } from '../_components/site';

export const metadata: Metadata = {
  title: 'Precios',
  description: 'Planes de ContabFlow para empresas que necesitan contabilidad automatica, inventario, facturacion y reportes tributarios.',
};

const plans = [
  {
    name: 'Basico',
    price: '$19.99',
    text: 'Para empresas que necesitan ordenar compras, ventas e inventario.',
    items: ['Clientes y proveedores', 'Compras y ventas', 'Inventario', 'Reportes base'],
  },
  {
    name: 'Profesional',
    price: '$49.99',
    text: 'Para equipos que requieren automatizacion contable y tributaria.',
    items: ['Todo lo incluido en Basico', 'Formulario 104', 'Formulario 102', 'Scanner local y OCR'],
    highlight: true,
  },
  {
    name: 'Empresarial',
    price: '$99.99',
    text: 'Para empresas con mayor operacion, auditoria y soporte prioritario.',
    items: ['Todo lo incluido en Profesional', 'Backups y restore', 'Auditoria avanzada', 'Soporte administrativo'],
  },
];

export default function PricingPage() {
  return (
    <PublicShell>
      <main>
        <section className="section">
          <div className="section-title">
            <h1>Planes para crecer sin perder control contable.</h1>
            <p>Elige el nivel que acompana tu operacion actual. Las mejoras son progresivas y mantienen la trazabilidad de la informacion.</p>
          </div>
          <div className="grid-3">
            {plans.map((plan) => (
              <article className={`card ${plan.highlight ? 'highlight' : ''}`} key={plan.name}>
                <h3>{plan.name}</h3>
                <p>{plan.text}</p>
                <div className="price">
                  <strong>{plan.price}</strong>
                  <span>/mes</span>
                </div>
                <ul className="check-list">
                  {plan.items.map((item) => (
                    <li key={item}>
                      <span className="check">✓</span>
                      {item}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>
        <CtaBand />
      </main>
    </PublicShell>
  );
}
