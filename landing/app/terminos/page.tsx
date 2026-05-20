import type { Metadata } from 'next';
import { PublicShell } from '../_components/site';

export const metadata: Metadata = {
  title: 'Terminos y condiciones',
  description: 'Terminos y condiciones de uso de ContabFlow.',
};

export default function TermsPage() {
  return (
    <PublicShell>
      <main className="section legal">
        <h1>Terminos y condiciones</h1>
        <p>Estos terminos regulan el uso de ContabFlow como plataforma SaaS contable.</p>

        <h2>Uso del servicio</h2>
        <p>
          El usuario es responsable de registrar informacion correcta, mantener credenciales seguras y revisar los resultados contables antes de presentar informacion oficial.
        </p>

        <h2>Disponibilidad</h2>
        <p>
          ContabFlow busca mantener continuidad operativa, pero pueden existir ventanas de mantenimiento, ajustes tecnicos o interrupciones de terceros.
        </p>

        <h2>Responsabilidad contable</h2>
        <p>
          La plataforma automatiza procesos y reportes, pero la revision profesional y cumplimiento normativo final corresponden al usuario o su asesor contable.
        </p>

        <h2>Planes y pagos</h2>
        <p>
          El acceso a modulos puede depender del plan contratado, vigencia de suscripcion y estado de pago.
        </p>
      </main>
    </PublicShell>
  );
}
