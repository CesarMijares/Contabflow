import type { Metadata } from 'next';
import { PublicShell } from '../_components/site';

export const metadata: Metadata = {
  title: 'Soporte',
  description: 'Soporte de ContabFlow para activacion, configuracion, scanner local, facturacion, impuestos y operacion contable.',
};

const topics = [
  'Instalacion del scanner local',
  'Configuracion de empresa y usuarios',
  'Facturacion, compras y pagos',
  'Declaraciones tributarias',
  'Backups y restauracion controlada',
  'Planes, billing y vigencia',
];

export default function SupportPage() {
  return (
    <PublicShell>
      <main className="section">
        <div className="section-title">
          <h1>Soporte para mantener tu operacion en marcha.</h1>
          <p>El equipo de ContabFlow acompana la configuracion inicial, uso del sistema y revision de procesos criticos.</p>
        </div>
        <div className="grid-3">
          {topics.map((topic) => (
            <article className="card" key={topic}>
              <div className="card-icon">✓</div>
              <h3>{topic}</h3>
              <p>Recibe orientacion para revisar configuracion, permisos, datos y trazabilidad del proceso.</p>
            </article>
          ))}
        </div>
      </main>
    </PublicShell>
  );
}
