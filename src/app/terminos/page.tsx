import type { Metadata } from 'next';
import { PublicLegalLayout } from '@/components/legal/public-legal-layout';

export const metadata: Metadata = {
  title: 'Terminos y Condiciones | ContabFlow',
  description: 'Terminos y condiciones comerciales de ContabFlow.',
};

export default function TermsPage() {
  return (
    <PublicLegalLayout
      title="Terminos y Condiciones"
      description="Condiciones comerciales y de uso aplicables al servicio digital ContabFlow."
    >
      <h2>Servicio</h2>
      <p>
        ContabFlow es una plataforma digital de contabilidad automatica para empresas. El acceso se
        ofrece por planes de suscripcion y puede incluir modulos contables, tributarios,
        administrativos, inventario, facturacion, reportes y automatizaciones.
      </p>

      <h2>Uso permitido</h2>
      <p>
        El usuario debe utilizar la plataforma con informacion licita, veraz y relacionada con su
        actividad comercial. Cada empresa es responsable de validar la informacion contable,
        tributaria y comercial que registra o genera en el sistema.
      </p>

      <h2>Planes y pagos</h2>
      <p>
        Los planes se activan segun el pago aprobado por pasarela o validacion administrativa de
        transferencia/deposito. La vigencia del plan se calcula desde la fecha de activacion. Los
        cambios de plan dentro de la pantalla comercial se manejan como mejoras hacia planes
        superiores.
      </p>

      <h2>Disponibilidad</h2>
      <p>
        ContabFlow busca mantener alta disponibilidad del servicio. Pueden existir interrupciones
        por mantenimiento, terceros, conectividad, pasarelas de pago o eventos fuera de control
        razonable.
      </p>

      <h2>Responsabilidad del usuario</h2>
      <ul>
        <li>Proteger sus credenciales.</li>
        <li>Asignar roles correctos a los usuarios de su empresa.</li>
        <li>Revisar reportes, declaraciones y asientos antes de presentarlos o usarlos formalmente.</li>
        <li>Mantener actualizados datos fiscales, bancarios y comerciales.</li>
      </ul>

      <h2>Soporte</h2>
      <p>
        Las solicitudes de soporte se atienden por los canales publicados en la pagina de contacto.
      </p>
    </PublicLegalLayout>
  );
}
