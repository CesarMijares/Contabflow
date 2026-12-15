import 'server-only';
/** Correo al cliente vía Resend, igual que src/lib/email.ts de la app principal.
 *  Requiere RESEND_API_KEY y EMAIL_FROM en contabflow-admin; sin ellas se omite sin fallar. */
const escapeHtml = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export async function notifyClientReply(t: { number: string; to: string; nombre: string; mensaje: string; eventKey: string }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) return { status: 'skipped' as const, reason: 'Faltan RESEND_API_KEY y/o EMAIL_FROM en contabflow-admin.' };
  if (!t.to.includes('@')) return { status: 'skipped' as const, reason: 'El ticket no tiene correo del cliente.' };
  const appUrl = String(process.env.APP_URL || 'https://contabflow.vercel.app').replace(/\/$/, '');
  const replyTo = String(process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'soporte@iatalenthub.com').trim();
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': `soporte-respuesta-${t.eventKey}` },
      body: JSON.stringify({
        from, to: [t.to], reply_to: replyTo,
        subject: `[${t.number}] Te respondimos`,
        html: `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;color:#0f172a;max-width:560px"><p>Hola ${escapeHtml(t.nombre)}, tenemos una respuesta a tu caso <b>${escapeHtml(t.number)}</b>:</p><blockquote style="border-left:3px solid #cbd5e1;margin:0;padding-left:12px">${escapeHtml(t.mensaje).replace(/\n/g, '<br>')}</blockquote><p><a href="${appUrl}/soporte">Ver y responder en ContabFlow</a></p><p style="color:#64748b;font-size:12px">Por seguridad, nunca te pediremos tu contraseña ni la clave de tu firma electrónica.</p></div>`,
        text: `Respuesta a tu caso ${t.number}: ${t.mensaje}\n\nVer en ${appUrl}/soporte`,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await res.json().catch(() => null)) as { id?: string } | null;
    if (!res.ok || !body?.id) return { status: 'error' as const, reason: `Resend respondió ${res.status}.` };
    return { status: 'sent' as const, id: body.id };
  } catch (e) {
    return { status: 'error' as const, reason: e instanceof Error ? e.message : 'Error de envío.' };
  }
}
