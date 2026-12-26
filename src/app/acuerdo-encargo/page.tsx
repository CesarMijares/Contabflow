import type { Metadata } from 'next';
import { PublicLegalLayout } from '@/components/legal/public-legal-layout';
import { LEGAL_TERMS_VERSION } from '@/lib/legal';

export const metadata: Metadata = {
  title: 'Acuerdo de Encargo del Tratamiento de Datos | ContabFlow',
  description:
    'Condiciones bajo las cuales ContabFlow trata, como encargado, los datos personales que cada empresa cliente registra en la plataforma.',
};

export default function DataProcessingAgreementPage() {
  return (
    <PublicLegalLayout
      title="Acuerdo de Encargo del Tratamiento de Datos Personales"
      description={`Versión ${LEGAL_TERMS_VERSION}. Anexo de los Términos y Condiciones de ContabFlow.`}
    >
      <p>
        Este acuerdo forma parte de los Términos y Condiciones de ContabFlow y se acepta junto con
        ellos. Regula el tratamiento de los datos personales que la empresa cliente registra en la
        plataforma para su propia operación. En lo relativo a esos datos, este acuerdo prevalece
        sobre cualquier otra condición del servicio.
      </p>

      <h2>1. Partes y papeles</h2>
      <ul>
        <li>
          <strong>Responsable del tratamiento:</strong> la empresa cliente que contrata ContabFlow
          (en adelante, &quot;el Cliente&quot;). Decide qué datos registra y para qué los usa.
        </li>
        <li>
          <strong>Encargado del tratamiento:</strong> ContabFlow, que trata esos datos únicamente
          para prestar el servicio y siguiendo las instrucciones del Cliente.
        </li>
      </ul>
      <p>
        Los datos de las cuentas de usuario, de la suscripción y del soporte no forman parte de este
        acuerdo: respecto de ellos ContabFlow es responsable y se rigen por la Política de
        Protección de Datos Personales.
      </p>

      <h2>2. Objeto y finalidad del tratamiento</h2>
      <p>ContabFlow tratará los datos personales del Cliente exclusivamente para:</p>
      <ul>
        <li>registrar y mostrar la información contable, tributaria, de inventario y de cartera del Cliente;</li>
        <li>emitir, firmar electrónicamente y enviar al SRI los comprobantes electrónicos del Cliente;</li>
        <li>enviar por correo esos comprobantes a los destinatarios que el Cliente indique;</li>
        <li>calcular la nómina de los empleados del Cliente y sus roles de pago;</li>
        <li>generar los reportes, anexos y formularios tributarios que el Cliente solicite;</li>
        <li>extraer los datos de las facturas de compra que el Cliente decida cargar;</li>
        <li>guardar respaldos y registros de auditoría que permitan restaurar y verificar la información;</li>
        <li>
          dar soporte: el personal autorizado de ContabFlow puede consultar los datos del Cliente en
          modo de solo lectura, con un motivo registrado, en sesiones de máximo treinta minutos y con
          registro en la bitácora de auditoría;
        </li>
        <li>
          revisar el estado de los comprobantes ante el SRI y adelantar su reenvío cuando el envío
          falla por causas transitorias, sin modificar su contenido.
        </li>
      </ul>
      <p>
        ContabFlow no usará estos datos para fines propios, comerciales, publicitarios ni para
        entrenar modelos de inteligencia artificial.
      </p>

      <h2>3. Datos personales tratados</h2>
      <p>El tratamiento comprende únicamente los siguientes datos:</p>
      <ul>
        <li>
          <strong>Clientes y proveedores del Cliente:</strong> tipo y número de identificación (RUC,
          cédula o pasaporte), nombre o razón social, dirección, correo electrónico y teléfono.
        </li>
        <li>
          <strong>Transportistas de guías de remisión:</strong> tipo y número de identificación,
          nombre o razón social y placa del vehículo.
        </li>
        <li>
          <strong>Transacciones:</strong> fechas, productos o servicios, cantidades, valores,
          impuestos, formas de pago, saldos y cobros o pagos asociados a cada persona.
        </li>
        <li>
          <strong>Comprobantes recibidos:</strong> los datos que contienen las facturas de compra que
          el Cliente carga, que son los mismos tipos de datos de proveedores y transacciones
          indicados arriba.
        </li>
        <li>
          <strong>Firma electrónica del Cliente:</strong> el archivo de firma (.p12) y su contraseña,
          que se guardan cifrados y solo se usan para firmar los comprobantes del Cliente.
        </li>
        <li>
          <strong>Usuarios que el Cliente invita:</strong> nombre, correo electrónico, rol, sesiones,
          dirección IP, dispositivo y las acciones que registran en la bitácora de auditoría.
        </li>
        <li>
          <strong>Empleados del Cliente:</strong> número de cédula, apellidos y nombres, cargo, fechas
          de ingreso y salida, sueldo y demás ingresos, aportes al IESS, número de cargas familiares y
          gastos personales proyectados por rubro, que se usan para los roles de pago, el Formulario
          107 y el anexo RDEP.
        </li>
      </ul>

      <h2>4. Datos sensibles</h2>
      <p>
        El servicio no está diseñado para tratar datos sensibles, como datos de salud, origen
        étnico, creencias, orientación sexual, datos biométricos o datos de niñas, niños y
        adolescentes. El Cliente se compromete a no registrarlos en campos de texto libre,
        observaciones ni archivos adjuntos. Si lo hace, el Cliente asume la responsabilidad de
        contar con la base legal correspondiente.
      </p>

      <h2>5. Titulares de los datos</h2>
      <p>
        Los titulares son los clientes, proveedores y transportistas del Cliente que sean personas
        naturales, los empleados del Cliente y los usuarios que el Cliente invita a la plataforma.
      </p>

      <h2>6. Obligaciones de ContabFlow como encargado</h2>
      <ul>
        <li>Tratar los datos solo para las finalidades del punto 2 y según las instrucciones documentadas del Cliente.</li>
        <li>
          Garantizar que las personas autorizadas a acceder a los datos estén obligadas a guardar
          confidencialidad, también después de terminada su relación con ContabFlow.
        </li>
        <li>
          Aplicar medidas de seguridad adecuadas: autenticación con verificación en dos pasos,
          roles y permisos por empresa, aislamiento de datos entre empresas, conexiones cifradas,
          cifrado de la firma electrónica, bitácora de auditoría y respaldos.
        </li>
        <li>
          Avisar al Cliente de cualquier vulneración de seguridad que afecte sus datos{' '}
          <strong>en un plazo máximo de dos días</strong> desde que ContabFlow tenga constancia de
          ella, por correo electrónico al dueño y a los administradores de la empresa, con la
          información disponible sobre lo ocurrido, los datos afectados y las medidas adoptadas.
          ContabFlow colaborará con el Cliente para que este pueda notificar a la Superintendencia
          de Protección de Datos Personales y a los titulares.
        </li>
        <li>
          Ayudar al Cliente a atender las solicitudes de los titulares, poniendo a su disposición
          las herramientas de consulta, corrección, exportación y eliminación de la plataforma.
        </li>
        <li>
          Entregar al Cliente, cuando lo solicite, la información necesaria para demostrar el
          cumplimiento de este acuerdo, y permitir auditorías razonables con aviso previo de al
          menos quince días y a costo del Cliente.
        </li>
        <li>
          Informar al Cliente si considera que una instrucción suya infringe la normativa de
          protección de datos.
        </li>
      </ul>

      <h2>7. Subencargados</h2>
      <p>
        El Cliente autoriza a ContabFlow a apoyarse en los siguientes proveedores, que tratan los
        datos solo para la función indicada:
      </p>
      <ul>
        <li><strong>Vercel Inc. (Estados Unidos):</strong> alojamiento de la aplicación y almacenamiento de archivos.</li>
        <li><strong>Google LLC, Firebase (Estados Unidos):</strong> autenticación y base de datos.</li>
        <li><strong>Google LLC, Gemini (Estados Unidos):</strong> extracción de datos de las facturas de compra que el Cliente decide cargar.</li>
        <li><strong>Resend (Estados Unidos):</strong> envío de comprobantes por correo electrónico.</li>
        <li>
          <strong>Functional Software, Inc., Sentry (Estados Unidos):</strong> registro de errores
          técnicos, con los datos personales filtrados antes de cada envío.
        </li>
      </ul>
      <p>
        ContabFlow exigirá a cada subencargado obligaciones de protección de datos equivalentes a
        las de este acuerdo y responderá ante el Cliente por su cumplimiento. Antes de incorporar o
        reemplazar un subencargado, ContabFlow avisará al Cliente con al menos quince días de
        anticipación. Si el Cliente no está de acuerdo, puede terminar el servicio y exportar sus
        datos antes del cambio.
      </p>
      <p>
        Los comprobantes electrónicos se envían al Servicio de Rentas Internas (SRI) por obligación
        legal del Cliente. El SRI no es subencargado de ContabFlow.
      </p>

      <h2>8. Transferencias internacionales</h2>
      <p>
        Los subencargados del punto 7 tratan los datos en Estados Unidos. El Cliente autoriza estas
        transferencias por ser necesarias para prestar el servicio. ContabFlow las realiza con las
        garantías descritas en la sección 9 de la Política de Protección de Datos Personales.
      </p>

      <h2>9. Obligaciones del Cliente como responsable</h2>
      <ul>
        <li>Contar con una base legal para registrar en la plataforma los datos de sus titulares.</li>
        <li>Informar a sus titulares sobre el tratamiento de sus datos, incluido el uso de ContabFlow como encargado.</li>
        <li>Dar instrucciones lícitas y registrar solo los datos necesarios para su operación.</li>
        <li>Mantener la confidencialidad de las credenciales y administrar los permisos de sus usuarios.</li>
        <li>
          Notificar a la Superintendencia de Protección de Datos Personales y a sus titulares cuando
          corresponda, con la colaboración de ContabFlow.
        </li>
      </ul>

      <h2>10. Derechos de los titulares</h2>
      <p>
        Las solicitudes de acceso, rectificación, actualización, eliminación, oposición,
        portabilidad y demás derechos sobre los datos del punto 3 las atiende el Cliente, como
        responsable. Si un titular se dirige directamente a ContabFlow, ContabFlow trasladará la
        solicitud al Cliente en un máximo de cinco días y no la responderá por su cuenta, salvo
        instrucción del Cliente.
      </p>
      <p>
        Los titulares pueden presentar en cualquier momento un reclamo directamente ante la
        Superintendencia de Protección de Datos Personales.
      </p>

      <h2>11. Conservación, devolución y eliminación</h2>
      <ul>
        <li>ContabFlow conserva los datos mientras el Cliente mantenga su cuenta activa.</li>
        <li>
          Al terminar el servicio, el Cliente dispone de treinta días para exportar su información.
          Vencido ese plazo, ContabFlow eliminará los datos de la plataforma en un máximo de
          noventa días.
        </li>
        <li>
          Las copias que existan en respaldos se eliminan al cumplirse su ciclo de retención, como
          máximo catorce semanas después. Mientras tanto se mantienen protegidas y no se usan.
        </li>
        <li>
          ContabFlow conservará solo los registros que una ley le obligue a mantener, durante el
          plazo que esa ley disponga, y los bloqueará para cualquier otro uso.
        </li>
      </ul>

      <h2>12. Duración</h2>
      <p>
        Este acuerdo rige mientras el Cliente use ContabFlow y hasta que termine la eliminación
        prevista en el punto 11. Las obligaciones de confidencialidad continúan después.
      </p>

      <h2>13. Ley aplicable</h2>
      <p>
        Este acuerdo se rige por la Ley Orgánica de Protección de Datos Personales del Ecuador, su
        reglamento y las resoluciones de la Superintendencia de Protección de Datos Personales.
      </p>
    </PublicLegalLayout>
  );
}
