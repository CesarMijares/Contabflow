import type { Metadata } from 'next';
import { PublicShell } from '../_components/site';

export const metadata: Metadata = {
  title: 'Contacto',
  description: 'Contacta al equipo de ContabFlow para activar una cuenta, solicitar soporte o coordinar una demostracion.',
};

export default function ContactPage() {
  return (
    <PublicShell>
      <main className="section">
        <div className="grid-2">
          <div className="section-title">
            <h1>Conversemos sobre tu operacion contable.</h1>
            <p>Escribenos para revisar planes, activacion, soporte tecnico o configuracion inicial de tu empresa.</p>
            <ul className="check-list">
              <li>
                <span className="check">✓</span>
                ventas@contabflow.com
              </li>
              <li>
                <span className="check">✓</span>
                soporte@contabflow.com
              </li>
              <li>
                <span className="check">✓</span>
                facturacion@contabflow.com
              </li>
            </ul>
          </div>
          <form className="card form">
            <label>
              Nombre
              <input className="input" name="name" placeholder="Tu nombre" />
            </label>
            <label>
              Correo
              <input className="input" name="email" placeholder="correo@empresa.com" type="email" />
            </label>
            <label>
              Mensaje
              <textarea className="textarea" name="message" placeholder="Cuéntanos que necesitas" />
            </label>
            <button className="btn btn-primary" type="button">
              Enviar solicitud
            </button>
          </form>
        </div>
      </main>
    </PublicShell>
  );
}
