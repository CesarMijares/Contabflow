import { escapeHtml, sendEmail, type EmailResult } from '@/lib/email';

/**
 * Correo de invitación a una empresa (Usuarios y roles).
 *
 * Firebase solo genera los enlaces de verificación y de creación de clave
 * (generateEmailVerificationLink / generatePasswordResetLink no envían nada):
 * este módulo es el que realmente escribe a la persona invitada, con Resend.
 * Si el envío no está configurado, sendEmail devuelve `skipped` y la UI avisa
 * que copie los enlaces a mano en vez de dar la invitación por enviada.
 */

export type InviteRole = 'owner' | 'admin' | 'accountant' | 'auxiliar_contable' | 'vendedor';

export const INVITE_ROLE_LABELS: Record<InviteRole, string> = {
  owner: 'Propietario',
  admin: 'Administrador',
  accountant: 'Contador',
  auxiliar_contable: 'Auxiliar contable',
  vendedor: 'Vendedor',
};

export type InviteEmailInput = {
  companyName: string;
  role: InviteRole;
  verificationLink: string;
  passwordResetLink: string;
};

export function buildInviteEmail({ companyName, role, verificationLink, passwordResetLink }: InviteEmailInput) {
  const empresa = companyName.trim() || 'tu empresa';
  const rol = INVITE_ROLE_LABELS[role] ?? role;
  const subject = `Te invitaron a ${empresa} en ContabFlow`;
  const text = [
    `Hola:`,
    ``,
    `Te invitaron a colaborar en ${empresa} en ContabFlow, con el rol de ${rol}.`,
    ``,
    `Para entrar, sigue estos dos pasos en orden:`,
    ``,
    `1. Verifica tu correo: ${verificationLink}`,
    `2. Crea tu contraseña: ${passwordResetLink}`,
    ``,
    `Después podrás iniciar sesión en ContabFlow con este correo y la contraseña que crees.`,
    `Los enlaces son personales y caducan: no los compartas. Si ya vencieron, pide a quien te invitó que pulse «Reenviar invitación».`,
    ``,
    `Si no esperabas esta invitación, ignora este correo: sin completar los dos pasos, nadie entra con tu correo.`,
    ``,
    `— ContabFlow`,
  ].join('\n');
  const html = [
    `<p>Hola:</p>`,
    `<p>Te invitaron a colaborar en <strong>${escapeHtml(empresa)}</strong> en ContabFlow, con el rol de <strong>${escapeHtml(rol)}</strong>.</p>`,
    `<p>Para entrar, sigue estos dos pasos en orden:</p>`,
    `<ol>`,
    `<li><a href="${escapeHtml(verificationLink)}">Verifica tu correo</a></li>`,
    `<li><a href="${escapeHtml(passwordResetLink)}">Crea tu contraseña</a></li>`,
    `</ol>`,
    `<p>Después podrás iniciar sesión en ContabFlow con este correo y la contraseña que crees. Los enlaces son personales y caducan: no los compartas. Si ya vencieron, pide a quien te invitó que pulse «Reenviar invitación».</p>`,
    `<p>Si no esperabas esta invitación, ignora este correo: sin completar los dos pasos, nadie entra con tu correo.</p>`,
    `<p>— ContabFlow</p>`,
  ].join('\n');
  return { subject, html, text };
}

export async function sendInviteEmail(
  to: string,
  input: InviteEmailInput
): Promise<EmailResult> {
  const { subject, html, text } = buildInviteEmail(input);
  return sendEmail({ to, subject, html, text });
}

/** Estado del envío tal como lo ve la UI: nunca se afirma un envío que no salió. */
export function inviteEmailStatus(result: EmailResult): {
  status: EmailResult['status'];
  message: string;
} {
  if (result.status === 'sent') {
    return { status: 'sent', message: 'El correo de invitación salió a la persona invitada.' };
  }
  if (result.status === 'skipped') {
    return {
      status: 'skipped',
      message: `El correo no salió (${result.reason}) Copia los enlaces y compártelos a mano.`,
    };
  }
  return {
    status: 'error',
    message: `El correo no salió (${result.error}) Copia los enlaces y compártelos a mano.`,
  };
}
