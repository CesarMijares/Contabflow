import { AppShell } from '../app-shell';
import { requireActor } from '../require-actor';
import { ReinicioMfaForm } from './reinicio-form';

export const dynamic = 'force-dynamic';

export default async function MfaPage() {
  const { actor, allowed } = await requireActor('mfa:reset');
  return (
    <AppShell actor={actor} active="/mfa" crumb="ContabFlow · Equipo / Seguridad" title="Verificación en dos pasos">
      {!allowed
        ? <div className="error">Tu rol ({actor.role}) no puede reiniciar la verificación en dos pasos. Solo el superadmin.</div>
        : <ReinicioMfaForm />}
    </AppShell>
  );
}
