import type { Metadata } from 'next';
import { PublicLegalLayout } from '@/components/legal/public-legal-layout';

export const metadata: Metadata = {
  title: 'Contacto | ContabFlow',
  description: 'Datos de contacto comercial y soporte de ContabFlow.',
};

export default function ContactPage() {
  return (
    <PublicLegalLayout
      title="Contacto"
      description="Canales de atencion para consultas comerciales, soporte y pagos."
    >
      <h2>Informacion de contacto</h2>
      <dl>
        <dt>Nombre comercial</dt>
        <dd>ContabFlow</dd>

        <dt>Correo de soporte</dt>
        <dd>
          <a href="mailto:soporte@contabflow.app">soporte@contabflow.app</a>
        </dd>

        <dt>Correo comercial</dt>
        <dd>
          <a href="mailto:ventas@contabflow.app">ventas@contabflow.app</a>
        </dd>

        <dt>Pais de operacion inicial</dt>
        <dd>Ecuador</dd>

        <dt>Telefono de atencion</dt>
        <dd>Configurar numero comercial antes de certificacion Datafast.</dd>
      </dl>

      <h2>Horario de atencion</h2>
      <p>
        Atencion comercial y soporte en dias laborables. Las solicitudes criticas se priorizan segun
        el plan contratado.
      </p>

      <h2>Pagos y facturacion</h2>
      <p>
        Para consultas de pagos con tarjeta, depositos, transferencias o validacion de planes,
        escribe a soporte@contabflow.app indicando empresa, correo de usuario y referencia de pago.
      </p>
    </PublicLegalLayout>
  );
}
