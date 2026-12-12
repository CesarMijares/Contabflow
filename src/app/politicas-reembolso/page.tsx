import type { Metadata } from 'next';
import { PublicLegalLayout } from '@/components/legal/public-legal-layout';
import { supportContact } from '@/lib/support';

const SUPPORT_EMAIL = supportContact().email;

export const metadata: Metadata = {
  title: 'Politicas de Reembolso | ContabFlow',
  description: 'Politicas de reembolso para planes y pagos de ContabFlow.',
};

export default function RefundPolicyPage() {
  return (
    <PublicLegalLayout
      title="Politicas de Reembolso"
      description="Condiciones para solicitar revision o reembolso de pagos realizados en ContabFlow."
    >
      <h2>Pagos elegibles para revision</h2>
      <p>
        Un pago puede revisarse cuando exista cobro duplicado, error de monto, activacion incorrecta
        del plan o una incidencia tecnica que impida usar el servicio contratado.
      </p>

      <h2>Pagos no reembolsables</h2>
      <p>
        Los periodos ya consumidos, servicios efectivamente usados, configuraciones realizadas y
        operaciones administrativas ejecutadas pueden no ser reembolsables, salvo obligacion legal
        aplicable o decision administrativa expresa.
      </p>

      <h2>Plazo de solicitud</h2>
      <p>
        Las solicitudes deben enviarse a {SUPPORT_EMAIL} con la referencia de pago, empresa,
        usuario, monto y motivo. El equipo revisara la solicitud y respondera por el mismo canal.
      </p>

      <h2>Medio de devolucion</h2>
      <p>
        Si procede un reembolso, se gestionara por el mismo medio de pago cuando sea posible o por
        el metodo acordado con el cliente.
      </p>
    </PublicLegalLayout>
  );
}
