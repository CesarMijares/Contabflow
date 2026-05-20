import type { Metadata } from 'next';
import { PublicShell } from '../_components/site';

export const metadata: Metadata = {
  title: 'Terminos y condiciones',
  description: 'Terminos y condiciones de uso de ContabFlow.',
};

export default function TermsPage() {
  return (
    <PublicShell>
      <main className="section legal">
        <h1>Terminos y condiciones</h1>
        <p>
          Estos terminos regulan el acceso y uso de ContabFlow como plataforma SaaS para gestion contable, operativa, tributaria y administrativa. Al crear una cuenta o usar el servicio, el usuario acepta estas condiciones.
        </p>

        <h2>Cuenta y usuarios autorizados</h2>
        <p>
          El cliente es responsable de administrar sus usuarios, roles, permisos, credenciales y empresas registradas. Toda actividad realizada desde una cuenta autenticada se presume efectuada por un usuario autorizado.
        </p>

        <h2>Uso permitido</h2>
        <p>
          El servicio debe utilizarse para fines licitos y relacionados con la gestion empresarial. No se permite intentar vulnerar la seguridad, acceder a informacion de terceros, interferir con la plataforma o utilizarla para procesar informacion no autorizada.
        </p>

        <h2>Informacion registrada</h2>
        <p>
          El usuario es responsable de la exactitud, origen, soporte documental y actualizacion de la informacion ingresada, incluyendo datos de clientes, proveedores, productos, facturas, compras, asientos, declaraciones y adjuntos.
        </p>

        <h2>Disponibilidad</h2>
        <p>
          ContabFlow busca mantener continuidad operativa, pero pueden existir mantenimientos, actualizaciones, fallas de conectividad, interrupciones de terceros o eventos fuera de control razonable. La plataforma puede aplicar cambios tecnicos para mejorar seguridad, rendimiento o funcionalidad.
        </p>

        <h2>Responsabilidad contable</h2>
        <p>
          La plataforma automatiza procesos, calculos y reportes como apoyo operativo. La revision profesional, validacion final, presentacion oficial y cumplimiento normativo corresponden al usuario, su contador, asesor tributario o representante autorizado.
        </p>

        <h2>Planes y pagos</h2>
        <p>
          El acceso a modulos, capacidad operativa, soporte y funcionalidades puede depender del plan contratado, vigencia de la suscripcion, estado de pago y condiciones comerciales aplicables. La falta de pago puede limitar, suspender o bloquear funcionalidades.
        </p>

        <h2>Backups y continuidad</h2>
        <p>
          ContabFlow puede ofrecer herramientas de respaldo y restauracion controlada. El cliente debe revisar periodicamente su informacion, conservar soportes externos cuando sea necesario y validar restauraciones antes de usarlas en procesos oficiales.
        </p>

        <h2>Integraciones</h2>
        <p>
          Algunas funciones dependen de proveedores externos, pasarelas de pago, servicios cloud, OCR, almacenamiento, autenticacion, correo o entidades tributarias. ContabFlow no controla completamente la disponibilidad o reglas de esos terceros.
        </p>

        <h2>Propiedad intelectual</h2>
        <p>
          La plataforma, diseno, codigo, flujos, documentacion y marca pertenecen a ContabFlow o a sus licenciantes. El cliente conserva la titularidad sobre los datos empresariales que registra en el sistema.
        </p>

        <h2>Limitacion de responsabilidad</h2>
        <p>
          En la medida permitida por la ley, ContabFlow no sera responsable por errores derivados de informacion incorrecta ingresada por el usuario, uso indebido, falta de revision profesional, interrupciones de terceros o decisiones tomadas sin validacion contable o legal.
        </p>

        <h2>Cambios en los terminos</h2>
        <p>
          ContabFlow puede actualizar estos terminos para reflejar cambios del servicio, normativos o comerciales. La version publicada en esta pagina sera la referencia vigente.
        </p>

        <h2>Contacto</h2>
        <p>
          Para consultas sobre estos terminos, escribe a soporte@contabflow.com.
        </p>
      </main>
    </PublicShell>
  );
}
