import type { Metadata } from 'next';
import { PublicLegalLayout } from '@/components/legal/public-legal-layout';

export const metadata: Metadata = {
  title: 'Politicas de Envio y Entrega | ContabFlow',
  description: 'Politicas de entrega aplicables al servicio digital ContabFlow.',
};

export default function DeliveryPolicyPage() {
  return (
    <PublicLegalLayout
      title="Politicas de Envio y Entrega"
      description="ContabFlow es un servicio digital SaaS; no realiza envios fisicos de productos."
    >
      <h2>Entrega del servicio</h2>
      <p>
        ContabFlow se entrega como acceso digital a una plataforma web. No existe envio fisico de
        productos, equipos o documentos impresos asociado a la suscripcion.
      </p>

      <h2>Activacion</h2>
      <p>
        La activacion del plan ocurre cuando el pago queda aprobado por la pasarela o validado por
        administracion en caso de deposito o transferencia. La vigencia del plan se calcula desde la
        fecha de activacion registrada en el sistema.
      </p>

      <h2>Acceso</h2>
      <p>
        El usuario accede al servicio mediante sus credenciales en el dominio de ContabFlow. La
        disponibilidad de modulos depende del plan contratado, rol asignado y estado de la empresa.
      </p>

      <h2>Incidencias de entrega</h2>
      <p>
        Si un pago fue aprobado y el plan no se activa, el usuario debe contactar soporte indicando
        correo, empresa, fecha, monto y referencia de transaccion.
      </p>
    </PublicLegalLayout>
  );
}
