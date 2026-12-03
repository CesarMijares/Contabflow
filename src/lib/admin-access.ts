/**
 * Acceso al panel de administración de la plataforma (ve todas las empresas).
 *
 * Reglas (falla cerrado):
 * - Solo los correos listados en ADMIN_PANEL_EMAILS (separados por coma) son administradores.
 * - Si ADMIN_PANEL_EMAILS no está definida, NADIE es administrador por correo.
 *   (Antes cualquier correo @contabflow.app lo era, aunque nadie hubiera verificado ese correo.)
 * - El correo debe estar verificado en Firebase Auth. Sin esto, cualquiera podría registrarse
 *   con un correo de la lista que no le pertenece.
 */
export function getAdminPanelEmails() {
  return [
    ...new Set(
      (process.env.ADMIN_PANEL_EMAILS ?? '')
        .split(',')
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean)
    ),
  ];
}

export type AdminCandidate = {
  email?: string | null;
  emailVerified?: boolean | null;
};

export function isAdminPanelUser(user: AdminCandidate | null | undefined) {
  if (!user?.email || user.emailVerified !== true) return false;
  return getAdminPanelEmails().includes(user.email.trim().toLowerCase());
}
