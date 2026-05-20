import type { Metadata } from 'next';
import { PublicShell } from '../_components/site';

export const metadata: Metadata = {
  title: 'Politica de privacidad',
  description: 'Politica de privacidad de ContabFlow.',
};

export default function PrivacyPage() {
  return (
    <PublicShell>
      <main className="section legal">
        <h1>Politica de privacidad</h1>
        <p>
          Esta politica describe como ContabFlow recopila, usa, conserva y protege la informacion asociada al uso de la plataforma. Al utilizar el servicio, el usuario acepta el tratamiento de datos necesario para operar los modulos contratados.
        </p>

        <h2>Responsable del tratamiento</h2>
        <p>
          ContabFlow actua como proveedor tecnologico de una plataforma SaaS contable. La empresa usuaria conserva la responsabilidad sobre la veracidad, autorizacion y licitud de la informacion que registra en el sistema.
        </p>

        <h2>Informacion tratada</h2>
        <p>
          Podemos procesar datos de empresa, usuarios autorizados, clientes, proveedores, documentos contables, facturas, comprobantes, adjuntos, imagenes, archivos, registros de auditoria, sesiones, planes contratados y eventos tecnicos necesarios para la operacion.
        </p>

        <h2>Finalidad</h2>
        <p>
          La informacion se utiliza para prestar el servicio, autenticar usuarios, aplicar permisos, generar reportes, mantener trazabilidad, automatizar procesos contables y tributarios, administrar suscripciones, brindar soporte y proteger la seguridad de la cuenta.
        </p>

        <h2>Base operativa del tratamiento</h2>
        <p>
          El tratamiento se realiza para ejecutar la relacion contractual con el cliente, cumplir obligaciones operativas del servicio, atender solicitudes de soporte y preservar la seguridad e integridad de la plataforma.
        </p>

        <h2>Seguridad</h2>
        <p>
          ContabFlow aplica controles razonables de seguridad, incluyendo autenticacion, roles, reglas de acceso, APIs seguras, auditoria, control de sesiones, backups y restricciones por empresa. Ningun sistema conectado a internet puede garantizar seguridad absoluta, por lo que el usuario tambien debe proteger sus credenciales y dispositivos.
        </p>

        <h2>Conservacion</h2>
        <p>
          Los datos se conservan mientras la cuenta permanezca activa o mientras sean necesarios para fines contables, tributarios, contractuales, de auditoria, seguridad o soporte. La eliminacion puede estar limitada por obligaciones legales o por respaldos operativos.
        </p>

        <h2>Terceros y servicios integrados</h2>
        <p>
          La plataforma puede integrarse con servicios de autenticacion, almacenamiento, pagos, analitica, OCR, infraestructura cloud y otros proveedores necesarios para prestar el servicio. Estas integraciones se limitan a la finalidad operativa correspondiente.
        </p>

        <h2>Derechos del usuario</h2>
        <p>
          El usuario puede solicitar acceso, correccion, actualizacion o eliminacion de informacion cuando corresponda y de acuerdo con las limitaciones legales, tecnicas y contables aplicables.
        </p>

        <h2>Cambios</h2>
        <p>
          ContabFlow puede actualizar esta politica para reflejar cambios operativos, regulatorios o tecnicos. La version publicada en esta pagina sera la referencia vigente.
        </p>

        <h2>Contacto</h2>
        <p>Para solicitudes relacionadas con privacidad, escribe a soporte@contabflow.com.</p>
      </main>
    </PublicShell>
  );
}
