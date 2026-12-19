import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { EXPORT_WINDOW_DAYS } from '@/lib/account-deletion';
import { BILLING_PLANS, normalizeBillingPlan, parsePlanExpiration } from '@/lib/billing';
import { daysUntil } from '@/lib/certificate-expiry';
import { escapeHtml, sendEmail } from '@/lib/email';
import { siteUrl } from '@/lib/site-url';

/**
 * Avisos por correo del vencimiento del plan (sección 7 de la lista de lanzamiento).
 *
 * Una vez al día se revisan las empresas y se escribe al dueño:
 *   7, 3 y 1 días antes, el día que vence y 3 días después.
 * Cada aviso se manda una sola vez por fecha de vencimiento: si el cliente renueva,
 * la fecha cambia y los avisos vuelven a empezar.
 *
 * Si el dueño pidió cancelar, no se le pide renovar: solo se le recuerda, el día
 * que vence y 3 días después, que puede descargar sus datos antes de que se eliminen.
 * Los avisos dentro de la app (campana) ya existían y se mantienen.
 */

export const PLAN_REMINDER_DAYS = [7, 3, 1, 0, -3] as const;
export type PlanReminderDay = (typeof PLAN_REMINDER_DAYS)[number];
const CANCELLED_REMINDER_DAYS: readonly number[] = [0, -3];

/** Días para descargar los datos después de terminar el servicio (Acuerdo de encargo, punto 11). */
export { EXPORT_WINDOW_DAYS };

/** Siempre con https:// aunque la variable venga sin esquema (enlaces de los correos). */
const appUrl = () => siteUrl();

const fechaLarga = (fecha: string) => {
  const [y, m, d] = fecha.split('-');
  return `${d}/${m}/${y}`;
};

function addDays(fecha: string, days: number) {
  const date = new Date(`${fecha}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function buildPlanReminder({
  dias,
  fechaVence,
  empresa,
  plan,
  cancelada,
}: {
  dias: PlanReminderDay;
  fechaVence: string;
  empresa: string;
  plan: string;
  cancelada: boolean;
}) {
  const vence = fechaLarga(fechaVence);
  const limiteExportar = fechaLarga(addDays(fechaVence, EXPORT_WINDOW_DAYS));
  const renovar = `${appUrl()}/pricing`;
  const misDatos = `${appUrl()}/mi-suscripcion`;

  let subject: string;
  let parrafos: string[];
  if (cancelada) {
    subject = dias === 0 ? `Tu suscripción a ContabFlow terminó hoy` : `Recuerda descargar los datos de ${empresa}`;
    parrafos = [
      `La suscripción de ${empresa} terminó el ${vence}, como pediste.`,
      `Tienes hasta el ${limiteExportar} para descargar todos tus datos desde Mi suscripción. Después de esa fecha se eliminarán según el Acuerdo de Encargo del Tratamiento de Datos.`,
      `Si cambias de opinión, puedes reactivar tu cuenta renovando el plan.`,
    ];
  } else if (dias > 0) {
    subject = dias === 1 ? `Tu plan de ContabFlow vence mañana` : `Tu plan de ContabFlow vence en ${dias} días`;
    parrafos = [
      `El plan ${plan} de ${empresa} vence el ${vence}.`,
      `Renuévalo antes de esa fecha para seguir emitiendo comprobantes y registrando tu contabilidad sin interrupciones.`,
    ];
  } else if (dias === 0) {
    subject = `Tu plan de ContabFlow vence hoy`;
    parrafos = [
      `El plan ${plan} de ${empresa} vence hoy, ${vence}.`,
      `Desde mañana no podrás emitir comprobantes ni registrar movimientos hasta renovar. Tu información sigue guardada.`,
    ];
  } else {
    subject = `Tu plan de ContabFlow venció`;
    parrafos = [
      `El plan ${plan} de ${empresa} venció el ${vence}, y por eso no puedes emitir comprobantes ni registrar movimientos.`,
      `Tu información sigue guardada. Renueva para retomar el trabajo, o descarga tus datos desde Mi suscripción hasta el ${limiteExportar}.`,
    ];
  }

  const enlaces = cancelada
    ? [{ label: 'Descargar mis datos', href: misDatos }]
    : dias < 0
      ? [
          { label: 'Renovar mi plan', href: renovar },
          { label: 'Descargar mis datos', href: misDatos },
        ]
      : [{ label: 'Renovar mi plan', href: renovar }];

  const html = `<!doctype html><html lang="es"><body style="font-family:Arial,sans-serif;color:#1f2937;line-height:1.5">
${parrafos.map((p) => `<p>${escapeHtml(p)}</p>`).join('\n')}
<p>${enlaces
    .map(
      (e) =>
        `<a href="${escapeHtml(e.href)}" style="display:inline-block;margin-right:12px;padding:10px 16px;background:#2563eb;color:#fff;border-radius:8px;text-decoration:none">${escapeHtml(e.label)}</a>`
    )
    .join('')}</p>
<p style="color:#6b7280;font-size:13px">Recibes este correo porque eres el dueño de ${escapeHtml(empresa)} en ContabFlow.</p>
</body></html>`;
  const text = [...parrafos, ...enlaces.map((e) => `${e.label}: ${e.href}`)].join('\n\n');
  return { subject, html, text };
}

export type PlanReminderReport = {
  revisadas: number;
  enviados: number;
  omitidos: number;
  detalle: { companyId: string; dias: number; estado: string }[];
};

export async function sendPlanExpiryReminders({ now = new Date() }: { now?: Date } = {}): Promise<PlanReminderReport> {
  const report: PlanReminderReport = { revisadas: 0, enviados: 0, omitidos: 0, detalle: [] };
  const companies = await adminDb.collection('companies').get();

  for (const company of companies.docs) {
    const data = company.data() || {};
    const expiration = parsePlanExpiration(data.planExpiresAt);
    if (!expiration) continue;
    if (String(data.status || 'active').toLowerCase() !== 'active') continue;
    report.revisadas += 1;

    const fechaVence = hoyEcuador(expiration);
    const dias = daysUntil(fechaVence, now);
    if (dias === null || !(PLAN_REMINDER_DAYS as readonly number[]).includes(dias)) continue;

    const cancelada = data.cancelacion?.estado === 'solicitada';
    if (cancelada && !CANCELLED_REMINDER_DAYS.includes(dias)) continue;

    const previo = data.avisoPlan as { fechaVence?: string; dias?: number[] } | undefined;
    const yaEnviados = previo?.fechaVence === fechaVence && Array.isArray(previo.dias) ? previo.dias : [];
    if (yaEnviados.includes(dias)) continue;

    const ownerId = String(data.ownerId || data.createdBy || '');
    const ownerEmail = ownerId ? String((await adminDb.collection('users').doc(ownerId).get()).data()?.email || '') : '';
    const plan = BILLING_PLANS[normalizeBillingPlan(data.plan)]?.name || 'actual';
    const empresa = String(data.name || data.legalName || 'tu empresa');
    const mensaje = buildPlanReminder({ dias: dias as PlanReminderDay, fechaVence, empresa, plan, cancelada });

    const result = await sendEmail({
      to: ownerEmail,
      subject: mensaje.subject,
      html: mensaje.html,
      text: mensaje.text,
      idempotencyKey: `plan-${company.id}-${fechaVence}-${dias}`,
    });

    report.detalle.push({ companyId: company.id, dias, estado: result.status });
    if (result.status === 'error') {
      // No se marca como enviado: mañana se vuelve a intentar.
      report.omitidos += 1;
      continue;
    }
    if (result.status === 'sent') report.enviados += 1;
    else report.omitidos += 1;

    await company.ref.set(
      {
        avisoPlan: {
          fechaVence,
          dias: [...yaEnviados, dias],
          ultimoEstado: result.status,
          actualizadoAt: FieldValue.serverTimestamp(),
        },
      },
      { merge: true }
    );
  }

  return report;
}

/** Como máximo una vez por día de Ecuador, aunque el cron se llame cada 15 minutos. */
export async function runDailyPlanExpiryReminders({ now = new Date() }: { now?: Date } = {}) {
  const stateRef = adminDb.collection('system').doc('cron_state');
  const today = hoyEcuador(now);
  const claimed = await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(stateRef);
    if (snap.data()?.planRemindersLastRun === today) return false;
    tx.set(stateRef, { planRemindersLastRun: today }, { merge: true });
    return true;
  });
  if (!claimed) return null;
  return sendPlanExpiryReminders({ now });
}
