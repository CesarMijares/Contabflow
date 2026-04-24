export function getAdminPanelEmails() {
  const configured = (process.env.ADMIN_PANEL_EMAILS ?? '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);

  const supportEmail = (process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? '')
    .trim()
    .toLowerCase();

  if (supportEmail) {
    configured.push(supportEmail);
  }

  return [...new Set(configured)];
}

export function isAdminPanelEmail(email?: string | null) {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  const configured = getAdminPanelEmails();

  if (configured.length > 0) {
    return configured.includes(normalized);
  }

  return normalized.endsWith('@contabflow.app');
}
