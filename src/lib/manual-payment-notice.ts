import { escapeHtml, sendEmail, type EmailResult } from '@/lib/email';
import { supportContact } from '@/lib/support';

/**
 * Aviso al equipo cuando entra un pago manual por aprobar (M-18).
 *
 * Antes la solicitud quedaba en PENDING_REVIEW sin que nadie se enterara:
 * si el equipo no entraba a la app interna, el cliente había pagado y
 * seguía sin plan. Ahora cada solicitud nueva escribe a soporte con los
 * datos para verificarla y el compromiso de respuesta.
 */

/** Compromiso de aprobación del pago manual, en horas hábiles. */
export const MANUAL_PAYMENT_SLA_HORAS_HABILES = 4;

export function buildManualPaymentNotice({
  empresa,
  correoCliente,
  plan,
  monto,
  metodo,
  banco,
  referencia,
  fechaPago,
}: {
  empresa: string;
  correoCliente: string;
  plan: string;
  monto: number;
  metodo: string;
  banco: string;
  referencia: string;
  fechaPago: string;
}) {
  const subject = `Pago manual por aprobar: ${empresa} · plan ${plan}`;
  const lineas = [
    `Entró una solicitud de pago manual en ContabFlow y está pendiente de aprobación.`,
    `Empresa: ${empresa}`,
    `Cliente: ${correoCliente}`,
    `Plan solicitado: ${plan}`,
    `Monto reportado: $${monto.toFixed(2)} USD`,
    `Método: ${metodo}${banco ? ` · ${banco}` : ''}`,
    `Referencia: ${referencia}`,
    `Fecha del pago: ${fechaPago}`,
    `Compromiso: aprobarla u observarla en máximo ${MANUAL_PAYMENT_SLA_HORAS_HABILES} horas hábiles desde la app interna (Billing). La vigencia del plan empieza desde la aprobación.`,
  ];
  const text = lineas.join('\n');
  const html = lineas.map((linea) => `<p>${escapeHtml(linea)}</p>`).join('\n');
  return { subject, html, text };
}

export async function notifyManualPaymentRequest(
  datos: Parameters<typeof buildManualPaymentNotice>[0]
): Promise<EmailResult> {
  const { subject, html, text } = buildManualPaymentNotice(datos);
  return sendEmail({ to: supportContact().email, subject, html, text });
}
