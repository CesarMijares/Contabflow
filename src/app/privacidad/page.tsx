import type { Metadata } from 'next';
import { PublicLegalLayout } from '@/components/legal/public-legal-layout';
import { LEGAL_TERMS_VERSION } from '@/lib/legal';
import { supportContact } from '@/lib/support';

const SUPPORT_EMAIL = supportContact().email;

export const metadata: Metadata = {
  title: 'Política de Protección de Datos | ContabFlow',
  description: 'Política de privacidad y protección de datos personales de ContabFlow.',
};

export default function PrivacyPage() {
  return (
    <PublicLegalLayout
      title="Política de Protección de Datos Personales"
      description={`Versión ${LEGAL_TERMS_VERSION}. Tratamiento de datos personales, empresariales y operativos en ContabFlow.`}
    >
      <p>
        Esta política informa cómo ContabFlow trata datos personales y empresariales para prestar el
        servicio SaaS. Se estructura con referencia a los principios y derechos reconocidos por la
        Ley Orgánica de Protección de Datos Personales del Ecuador y demás normativa aplicable.
      </p>

      <h2>1. Responsable y encargado del tratamiento</h2>
      <p>
        ContabFlow actúa como proveedor tecnológico y, según el contexto, puede actuar como
        responsable del tratamiento respecto de datos de cuenta, facturación, seguridad y soporte, y
        como encargado respecto de datos que el cliente carga para operar su contabilidad, clientes,
        proveedores, documentos, asientos, reportes e inventario.
      </p>

      <h2>2. Datos tratados</h2>
      <ul>
        <li>Datos de identificación: nombre, correo, rol, estado de usuario y empresa activa.</li>
        <li>Datos empresariales: razón social, RUC, direcciones, configuración fiscal, usuarios y permisos.</li>
        <li>Datos contables y operativos: clientes, proveedores, compras, ventas, facturas, notas, pagos, asientos, inventario, reportes y anexos.</li>
        <li>Datos técnicos y de seguridad: IP, navegador, dispositivo, sesiones, auditoría, eventos de acceso y ubicación si el usuario la autoriza.</li>
        <li>Datos de pago: plan, estado de suscripción, comprobantes, referencias y datos parciales entregados por pasarelas. No almacenamos CVV ni número completo de tarjeta.</li>
        <li>Datos de uso del servicio: qué tipo de acción se hizo (por ejemplo, «factura autorizada» o «compras importadas»), la empresa y el usuario por su identificador interno, el día y un registro de ingreso por persona y por día. No incluyen montos, RUC, nombres de clientes o proveedores ni el contenido de los comprobantes.</li>
      </ul>

      <h2>3. Finalidades</h2>
      <ul>
        <li>Crear y administrar cuentas, empresas, roles y permisos.</li>
        <li>Prestar módulos contables, tributarios, inventario, facturación, reportes y automatizaciones.</li>
        <li>Procesar pagos, validar suscripciones y aplicar restricciones por mora.</li>
        <li>Generar auditoría, seguridad, trazabilidad, respaldos y restauraciones controladas.</li>
        <li>Atender soporte, solicitudes contractuales, incidentes y requerimientos legales.</li>
        <li>Prevenir fraude, accesos indebidos, abuso del servicio y riesgos informáticos.</li>
        <li>Medir el uso del servicio para mejorarlo y ofrecer ayuda a quien se queda atascado en la configuración inicial.</li>
      </ul>

      <h2>4. Base de legitimación</h2>
      <p>
        El tratamiento puede basarse en la aceptación del usuario, ejecución de la relación
        contractual, cumplimiento de obligaciones legales, interés legítimo en seguridad y
        continuidad del servicio, y demás bases permitidas por la normativa ecuatoriana aplicable.
      </p>

      <h2>5. Derechos del titular</h2>
      <p>
        Cuando corresponda, el titular puede solicitar acceso, información, actualización,
        rectificación, eliminación, oposición, anulación, limitación del tratamiento, portabilidad y
        revocatoria del consentimiento, de acuerdo con los requisitos, límites y excepciones legales.
      </p>

      <h2>6. Conservación</h2>
      <p>
        Los datos se conservan mientras exista relación contractual, necesidad operativa, obligación
        legal, soporte, auditoría, seguridad, facturación, defensa de derechos o requerimiento de
        autoridad. Cuando la conservación deje de ser necesaria, los datos podrán ser eliminados,
        anonimizados o bloqueados conforme a la ley y políticas internas. Los registros diarios de uso
        del servicio se borran a los 13 meses; las fechas de los hitos de uso (por ejemplo, la primera
        factura autorizada) se conservan mientras exista la cuenta y se borran con ella.
      </p>

      <h2>7. Baja del servicio y eliminación de datos</h2>
      <p>
        El cliente puede solicitar la baja definitiva del servicio. ContabFlow validará identidad,
        autorización, estado de pagos y alcance de la solicitud. Si procede, se podrá entregar o
        permitir exportar información, desactivar accesos y eliminar o anonimizar datos operativos,
        conservando solo lo necesario por ley, auditoría, seguridad, facturación o defensa de
        derechos.
      </p>

      <h2>8. Encargados, proveedores y transferencias</h2>
      <p>
        Para operar el servicio pueden intervenir proveedores de infraestructura, autenticación,
        almacenamiento, pasarelas de pago, correo, monitoreo, analítica, IA o soporte. ContabFlow
        procurará que dichos proveedores apliquen medidas razonables de seguridad, confidencialidad
        y protección de datos. Los datos de uso del servicio se guardan en nuestra propia
        infraestructura y no se envían a terceros. Google Analytics se usa solo en las páginas
        públicas (inicio, contacto, páginas legales, inicio de sesión y registro), no dentro de la
        aplicación.
      </p>

      <h2>9. Seguridad</h2>
      <p>
        ContabFlow aplica controles técnicos y organizativos como autenticación, roles, APIs
        seguras, auditoría, trazabilidad, sesiones activas, reglas de base de datos, respaldos y
        restricciones de acceso. Ningún sistema es invulnerable, por lo que el cliente debe proteger
        credenciales, dispositivos y usuarios autorizados.
      </p>

      <h2>10. Contacto</h2>
      <p>
        Para ejercer derechos de protección de datos o solicitar baja/eliminación, escribe a
        {SUPPORT_EMAIL}. La solicitud
        debe identificar al titular, empresa, alcance requerido y medio de contacto.
      </p>
    </PublicLegalLayout>
  );
}
