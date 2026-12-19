import type { Metadata } from 'next';
import { PublicLegalLayout } from '@/components/legal/public-legal-layout';
import { supportContact, whatsappLink } from '@/lib/support';
import { SUPPORT_HOURS_LABEL } from '@/lib/support-hours';

export const metadata: Metadata = {
  title: 'Contacto | ContabFlow',
  description: 'Canales de soporte, horario de atención y contacto comercial de ContabFlow.',
};

/** Contacto público (ítem 55): sirve también a quien no puede iniciar sesión. */
export default function ContactPage() {
  const { email, whatsapp } = supportContact();
  const wa = whatsappLink(whatsapp, 'Hola, necesito ayuda con ContabFlow. Empresa y RUC: ');
  return (
    <PublicLegalLayout title="Contacto" description="Canales de atención para soporte, pagos y consultas comerciales.">
      <h2>Soporte</h2>
      <dl>
        <dt>Correo de soporte</dt>
        <dd>
          <a href={`mailto:${email}`}>{email}</a>
        </dd>

        <dt>WhatsApp</dt>
        <dd>
          {wa ? (
            <a href={wa} target="_blank" rel="noopener noreferrer">
              Escribir por WhatsApp (+{whatsapp})
            </a>
          ) : (
            'Próximamente.'
          )}
        </dd>

        <dt>Horario de atención</dt>
        <dd>{SUPPORT_HOURS_LABEL}.</dd>

        <dt>Estado del servicio</dt>
        <dd>
          <a href="https://contabflow.betteruptime.com" target="_blank" rel="noopener noreferrer">
            contabflow.betteruptime.com
          </a>
        </dd>
      </dl>

      <h2>¿No puedes entrar a tu cuenta?</h2>
      <p>
        Primero prueba «¿La olvidaste?» en la pantalla de inicio de sesión. Si no te llega el correo o te pide un código
        que no recibes, escríbenos al correo o por WhatsApp con el nombre de tu empresa, su RUC y el correo con que
        entras. Te respondemos dentro del horario de atención.
      </p>
      <p>
        <strong>Por seguridad, nunca te pediremos tu contraseña ni la clave de tu firma electrónica.</strong>
      </p>

      <h2>Tiempos de respuesta</h2>
      <p>
        Los tickets creados desde la app tienen un plazo de primera respuesta según su prioridad: 1 hora hábil si no
        puedes facturar ni entrar, 4 horas hábiles si un proceso importante no funciona, 1 día hábil si hay una forma de
        seguir y 2 días hábiles para consultas. Los plazos corren solo dentro del horario de atención.
      </p>

      <h2>Pagos y facturación</h2>
      <p>
        Para consultas de pagos, depósitos, transferencias o validación de planes, escribe a {email} indicando la
        empresa, el correo de usuario y la referencia de pago.
      </p>

      <h2>Datos comerciales</h2>
      <dl>
        <dt>Nombre comercial</dt>
        <dd>ContabFlow</dd>
        <dt>País de operación</dt>
        <dd>Ecuador</dd>
      </dl>
    </PublicLegalLayout>
  );
}
