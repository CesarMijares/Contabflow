import type { Metadata } from 'next';
import { PublicShell } from '../_components/site';

export const metadata: Metadata = {
  title: 'Politica de privacidad',
  description: 'Politica de privacidad de ContabFlow.',
};

export default function PrivacyPage() {
  return (
    <PublicShell>
      <main className="section legal">
        <h1>Politica de privacidad</h1>
        <p>ContabFlow trata la informacion de sus usuarios con enfoque operativo, contable y de seguridad.</p>

        <h2>Informacion que se procesa</h2>
        <p>
          Podemos procesar datos de empresa, usuarios, clientes, proveedores, documentos contables, facturas, comprobantes, adjuntos y registros de auditoria.
        </p>

        <h2>Uso de la informacion</h2>
        <p>
          La informacion se usa para prestar el servicio, generar reportes, controlar accesos, mantener trazabilidad y facilitar procesos contables y tributarios.
        </p>

        <h2>Seguridad</h2>
        <p>
          El sistema usa autenticacion, roles, reglas de acceso, APIs seguras, auditoria y controles de sesion para proteger la informacion.
        </p>

        <h2>Contacto</h2>
        <p>Para solicitudes relacionadas con privacidad puedes escribir a soporte@contabflow.com.</p>
      </main>
    </PublicShell>
  );
}
