import { escapeHtml, sendEmail, type EmailResult } from '@/lib/email';
import { siteUrl } from '@/lib/site-url';

/**
 * Avisos por correo a miembros del equipo (Ola 2: M-07, M-11, M-16).
 * Antes estos cambios pasaban en silencio: te agregaban a una empresa,
 * te cambiaban el rol, te eliminaban o revocaban tus sesiones y solo te
 * enterabas al entrar.
 */

const ROLE_LABELS: Record<string, string> = {
  owner: 'Dueño',
  admin: 'Administrador',
  accountant: 'Contador',
  contador: 'Contador',
  auxiliar_contable: 'Auxiliar contable',
  vendedor: 'Vendedor',
};

export const roleLabel = (role: string) => ROLE_LABELS[role] || role;

function correo(subject: string, parrafos: string[], enlace?: { label: string; href: string }) {
  const html = [
    ...parrafos.map((p) => `<p>${escapeHtml(p)}</p>`),
    enlace
      ? `<p><a href="${escapeHtml(enlace.href)}">${escapeHtml(enlace.label)}</a></p>`
      : '',
    '<p>— ContabFlow</p>',
  ]
    .filter(Boolean)
    .join('\n');
  const text = [...parrafos, enlace ? `${enlace.label}: ${enlace.href}` : '', '— ContabFlow']
    .filter(Boolean)
    .join('\n\n');
  return { subject, html, text };
}

/** M-07: te agregaron a una empresa con tu cuenta ya verificada. */
export function buildMemberAddedEmail({ empresa, role }: { empresa: string; role: string }) {
  return correo(
    `Te agregaron a ${empresa} en ContabFlow`,
    [
      'Hola:',
      `Te invitaron a la empresa ${empresa} en ContabFlow con el rol ${roleLabel(role)}. La invitación vence en 7 días y no ocupa cupo hasta que la aceptes.`,
      'Si no reconoces esta empresa, rechaza la invitación al entrar; no tendrás acceso ni ocupará cupo.',
    ],
    { label: 'Revisar la invitación', href: `${siteUrl()}/invitaciones` }
  );
}

/** M-16: tu rol en una empresa cambió. */
export function buildRoleChangedEmail({
  empresa,
  roleAnterior,
  roleNuevo,
}: {
  empresa: string;
  roleAnterior: string;
  roleNuevo: string;
}) {
  return correo(
    `Tu rol en ${empresa} cambió a ${roleLabel(roleNuevo)}`,
    [
      'Hola:',
      `Tu rol en la empresa ${empresa} en ContabFlow cambió de ${roleLabel(roleAnterior)} a ${roleLabel(roleNuevo)}. Desde tu próximo ingreso verás los módulos de tu nuevo rol.`,
      'Si no esperabas este cambio, habla con el dueño o administrador de la empresa.',
    ],
    { label: 'Revisar la invitación', href: `${siteUrl()}/invitaciones` }
  );
}

/** M-16: te retiraron de una empresa. */
export function buildMemberRemovedEmail({ empresa }: { empresa: string }) {
  return correo(`Te retiraron de ${empresa} en ContabFlow`, [
    'Hola:',
    `Ya no formas parte de la empresa ${empresa} en ContabFlow y cerramos tus sesiones abiertas de esa cuenta. Tu cuenta de ContabFlow sigue activa para las demás empresas donde participes.`,
    'Si crees que fue un error, habla con el dueño o administrador de la empresa.',
  ]);
}

/** M-11: se revocaron sesiones de tu cuenta. */
export function buildSessionsRevokedEmail({ cantidad }: { cantidad: number }) {
  return correo('Se cerraron sesiones de tu cuenta de ContabFlow', [
    'Hola:',
    cantidad === 1
      ? 'Se revocó una sesión de tu cuenta de ContabFlow desde la configuración de seguridad.'
      : `Se revocaron ${cantidad} sesiones de tu cuenta de ContabFlow en otros dispositivos desde la configuración de seguridad.`,
    'Si no fuiste tú, cambia tu contraseña de inmediato desde «¿La olvidaste?» y revisa tu configuración de seguridad.',
  ]);
}

async function enviar(to: string, mensaje: { subject: string; html: string; text: string }) {
  if (!to) return { status: 'skipped' } as EmailResult;
  return sendEmail({ to, ...mensaje });
}

export const sendMemberAddedEmail = (to: string, datos: Parameters<typeof buildMemberAddedEmail>[0]) =>
  enviar(to, buildMemberAddedEmail(datos));
export const sendRoleChangedEmail = (to: string, datos: Parameters<typeof buildRoleChangedEmail>[0]) =>
  enviar(to, buildRoleChangedEmail(datos));
export const sendMemberRemovedEmail = (to: string, datos: Parameters<typeof buildMemberRemovedEmail>[0]) =>
  enviar(to, buildMemberRemovedEmail(datos));
export const sendSessionsRevokedEmail = (to: string, datos: Parameters<typeof buildSessionsRevokedEmail>[0]) =>
  enviar(to, buildSessionsRevokedEmail(datos));
