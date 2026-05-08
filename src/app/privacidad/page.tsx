import type { Metadata } from 'next';
import { PublicLegalLayout } from '@/components/legal/public-legal-layout';

export const metadata: Metadata = {
  title: 'Politica de Privacidad | ContabFlow',
  description: 'Politica de privacidad de ContabFlow.',
};

export default function PrivacyPage() {
  return (
    <PublicLegalLayout
      title="Politica de Privacidad"
      description="Como tratamos los datos personales, empresariales y transaccionales usados en ContabFlow."
    >
      <h2>Responsable del tratamiento</h2>
      <p>
        ContabFlow provee una plataforma SaaS para gestion contable, tributaria, inventario,
        facturacion y procesos administrativos. Los datos son tratados para operar el servicio,
        atender solicitudes, procesar pagos y mantener registros de seguridad y auditoria.
      </p>

      <h2>Datos que podemos tratar</h2>
      <ul>
        <li>Datos de cuenta: nombre, correo, rol, empresa activa y preferencias de usuario.</li>
        <li>Datos empresariales: razon social, RUC, direccion, configuracion fiscal y usuarios autorizados.</li>
        <li>Datos operativos: clientes, proveedores, compras, facturas, pagos, asientos y reportes.</li>
        <li>Datos de soporte y seguridad: logs, eventos de auditoria, direccion IP y datos tecnicos del navegador.</li>
        <li>Datos de pago: referencia de transacciones, plan solicitado, estado y comprobantes. No almacenamos numeros completos de tarjetas.</li>
      </ul>

      <h2>Finalidad</h2>
      <p>
        Usamos la informacion para prestar el servicio contratado, validar identidad y permisos,
        procesar pagos, generar reportes, cumplir obligaciones legales aplicables, prevenir fraude
        y mejorar la operacion de la plataforma.
      </p>

      <h2>Pasarelas de pago</h2>
      <p>
        Los pagos con tarjeta se procesan mediante proveedores externos certificados. ContabFlow
        recibe identificadores, estado de transaccion, marca de tarjeta y datos parciales necesarios
        para conciliacion, pero no recibe ni almacena el numero completo de la tarjeta ni CVV.
      </p>

      <h2>Conservacion</h2>
      <p>
        Conservamos la informacion mientras exista una relacion comercial, por el tiempo necesario
        para soporte, auditoria, cumplimiento legal o defensa de derechos. El usuario puede solicitar
        revision, actualizacion o eliminacion cuando corresponda legalmente.
      </p>

      <h2>Contacto</h2>
      <p>
        Para solicitudes relacionadas con privacidad, escribe a soporte@contabflow.app.
      </p>
    </PublicLegalLayout>
  );
}
