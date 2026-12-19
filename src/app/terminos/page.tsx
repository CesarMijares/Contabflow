import type { Metadata } from 'next';
import Link from 'next/link';
import { PublicLegalLayout } from '@/components/legal/public-legal-layout';
import { LEGAL_TERMS_VERSION } from '@/lib/legal';
import { supportContact } from '@/lib/support';

const SUPPORT_EMAIL = supportContact().email;

export const metadata: Metadata = {
  title: 'Términos y Condiciones | ContabFlow',
  description: 'Términos y condiciones comerciales de ContabFlow.',
};

export default function TermsPage() {
  return (
    <PublicLegalLayout
      title="Términos y Condiciones de Uso"
      description={`Versión ${LEGAL_TERMS_VERSION}. Condiciones aplicables al acceso, suscripción y uso del sistema ContabFlow.`}
    >
      <p>
        Este documento regula la relación entre el proveedor del servicio ContabFlow y la persona
        natural o jurídica que contrata, administra o utiliza la plataforma. Su aceptación por medio
        electrónico se considera manifestación expresa de voluntad para el uso del servicio, sin
        perjuicio de los contratos, anexos o facturas que puedan emitirse.
      </p>

      <h2>1. Naturaleza del servicio</h2>
      <p>
        ContabFlow es una plataforma SaaS de apoyo para procesos contables, tributarios,
        administrativos, inventario, facturación, cuentas por cobrar, cuentas por pagar, reportes,
        respaldos y automatizaciones. El sistema no sustituye la revisión profesional del contador,
        auditor, asesor tributario o representante legal del cliente.
      </p>

      <h2>2. Marco normativo de referencia</h2>
      <p>
        Estos términos se estructuran tomando como referencia la normativa ecuatoriana aplicable a
        contratación electrónica, mensajes de datos, protección de datos personales, propiedad
        intelectual, relaciones de consumo y obligaciones contractuales, incluyendo la Ley de
        Comercio Electrónico, Firmas Electrónicas y Mensajes de Datos, la Ley Orgánica de Protección
        de Datos Personales y el Código Orgánico de la Economía Social de los Conocimientos,
        Creatividad e Innovación.
      </p>

      <h2>3. Cuenta, usuarios y autorización</h2>
      <ul>
        <li>El cliente declara que cuenta con autorización suficiente para registrar y administrar la empresa en ContabFlow.</li>
        <li>El administrador de la empresa es responsable de asignar roles, permisos y accesos internos.</li>
        <li>Cada usuario debe mantener confidenciales sus credenciales y reportar accesos no autorizados.</li>
        <li>La actividad realizada con credenciales válidas podrá ser registrada para fines de seguridad, auditoría y trazabilidad.</li>
      </ul>

      <h2>4. Suscripciones, pagos y bloqueo por mora</h2>
      <p>
        El acceso a ContabFlow se presta mediante planes de suscripción mensual, anual o los que se
        publiquen comercialmente. La vigencia inicia cuando el pago sea aprobado por pasarela,
        transferencia, depósito o validación administrativa.
      </p>
      <p>
        Si la suscripción vence o existe mora, ContabFlow podrá restringir el acceso al sistema,
        pasar la cuenta a modo limitado o solo lectura, impedir nuevas cargas, descargas, emisión de
        documentos, modificaciones, respaldos o integraciones hasta la regularización del pago. Esta
        restricción busca proteger la continuidad operativa, la seguridad de la información y el
        equilibrio económico del servicio.
      </p>

      <h2>5. Uso permitido y responsabilidades del cliente</h2>
      <ul>
        <li>Registrar información lícita, veraz, actualizada y vinculada a su actividad económica.</li>
        <li>Validar documentos, asientos, declaraciones, anexos y reportes antes de presentarlos ante terceros o autoridades.</li>
        <li>Mantener respaldos propios cuando su política interna así lo exija.</li>
        <li>Configurar correctamente RUC, datos fiscales, certificados, usuarios, cuentas contables e impuestos.</li>
        <li>No usar el sistema para fraude, evasión, suplantación, acceso no autorizado, daño informático o manipulación indebida de información.</li>
      </ul>

      <h2>6. Propiedad intelectual y prohibición de reventa</h2>
      <p>
        ContabFlow, su software, diseño, flujos, código, documentación, marcas, interfaz, modelos de
        datos, reportes, automatizaciones y materiales asociados pertenecen a su titular o a quienes
        hayan licenciado componentes para su uso. El cliente recibe una licencia limitada, revocable,
        no exclusiva, no transferible y condicionada al pago y cumplimiento de estos términos.
      </p>
      <p>
        Se prohíbe copiar, revender, sublicenciar, arrendar, franquiciar, clonar, explotar,
        descompilar, realizar ingeniería inversa o poner el sistema a disposición de terceros como
        servicio propio sin autorización escrita. La infracción podrá generar suspensión inmediata,
        terminación del servicio y acciones legales.
      </p>

      <h2>7. Datos, baja del servicio y eliminación</h2>
      <p>
        El cliente puede solicitar la baja del servicio cuando decida no continuar utilizando el
        software. Antes de la eliminación, ContabFlow podrá habilitar un periodo razonable para
        exportar respaldos permitidos, siempre que no exista mora, bloqueo legal, requerimiento de
        autoridad competente, investigación de seguridad o deuda pendiente.
      </p>
      <p>
        Recibida y validada la solicitud de baja, ContabFlow podrá desactivar usuarios, suspender
        accesos, conservar únicamente registros necesarios para obligaciones legales, auditoría,
        seguridad, defensa de derechos, facturación o trazabilidad, y eliminar o anonimizar los datos
        operativos cuando corresponda conforme a la ley aplicable.
      </p>

      <p>
        Respecto de los datos personales que el cliente registra para su propia operación,
        ContabFlow actúa como encargado del tratamiento conforme al{' '}
        <Link href="/acuerdo-encargo">Acuerdo de Encargo del Tratamiento de Datos Personales</Link>, que
        forma parte de estos términos y se acepta junto con ellos.
      </p>

      <h2>8. Disponibilidad, mantenimiento y terceros</h2>
      <p>
        El servicio puede depender de proveedores externos como hosting, autenticación, bases de
        datos, pasarelas de pago, almacenamiento, correo, servicios de IA, internet, escáner local,
        Firebase, Vercel, Datafast, Stripe u otros. Pueden existir interrupciones por mantenimiento,
        fuerza mayor, fallas de terceros, conectividad, ataques, cambios regulatorios o eventos fuera
        de control razonable.
      </p>

      <h2>9. Limitación de responsabilidad</h2>
      <p>
        ContabFlow provee herramientas tecnológicas de apoyo. El cliente es responsable de la
        exactitud de sus datos, del cumplimiento tributario, laboral, societario y contable, y de la
        revisión profesional de la información antes de presentarla o usarla formalmente.
      </p>

      <h2>10. Modificaciones</h2>
      <p>
        ContabFlow podrá actualizar estos términos para reflejar cambios legales, técnicos,
        comerciales o de seguridad. Cuando la actualización sea relevante, el sistema podrá solicitar
        nueva aceptación antes de continuar.
      </p>

      <h2>11. Contacto</h2>
      <p>
        Para soporte contractual, baja del servicio o solicitudes formales, el cliente podrá usar los
        canales publicados por ContabFlow o el correo {SUPPORT_EMAIL}.
      </p>
    </PublicLegalLayout>
  );
}
