import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { proximosVencimientos, type Deadline } from '@/lib/tax-calendar';
import { sendEmail } from '@/lib/email';
import { buildTaxReminder, vencimientosPorAvisar } from '@/lib/tax-deadline-notice';

const clean = (v: unknown) => String(v ?? '').trim();

/** M-29: aviso por correo 3 días antes, 1 día antes y el día del vencimiento tributario. */
export async function sendTaxDeadlineReminders({ now = new Date() }: { now?: Date } = {}) {
  const report = { revisadas: 0, enviados: 0, omitidos: 0 };
  const companies = await adminDb.collection('companies').get();
  for (const company of companies.docs) {
    const c = company.data() || {};
    if (String(c.status || 'active').toLowerCase() !== 'active') continue;
    const [firmaSnap, regimenSnap] = await Promise.all([
      company.ref.collection('config').doc('perfil_firma').get(),
      company.ref.collection('config').doc('obligaciones').get(),
    ]);
    const regimen = regimenSnap.data() ?? {};
    const perfil = {
      ruc: clean(c.ruc || firmaSnap.data()?.ruc),
      contribuyente_rimpe: Boolean(regimen.contribuyente_rimpe),
      negocio_popular: Boolean(regimen.negocio_popular),
      agente_retencion: Boolean(regimen.agente_retencion),
      obligado_contabilidad: Boolean(regimen.obligado_contabilidad),
    };
    if (!perfil.ruc) continue;
    const items = vencimientosPorAvisar(proximosVencimientos(perfil, { hoy: now, horizonteDias: 4 }));
    if (!items.length) continue;
    report.revisadas += 1;
    const claves = items.map((d) => `${d.id}-${d.vence}-${d.diasRestantes}`);
    const previas: string[] = Array.isArray(c.avisoTributario?.claves) ? c.avisoTributario.claves : [];
    const nuevas = items.filter((_, i) => !previas.includes(claves[i]));
    if (!nuevas.length) continue;

    const miembros = await company.ref.collection('users').get();
    const uids = miembros.docs
      .filter((m) => ['owner', 'admin', 'accountant', 'contador'].includes(clean(m.data()?.role).toLowerCase()))
      .map((m) => m.id);
    const emails = new Set<string>();
    for (const uid of uids.slice(0, 20)) {
      const email = clean((await adminDb.collection('users').doc(uid).get()).data()?.email);
      if (email) emails.add(email);
    }
    if (!emails.size) { report.omitidos += 1; continue; }
    const empresa = clean(c.companyName || c.legalName || c.name) || perfil.ruc;
    const mensaje = buildTaxReminder(empresa, nuevas);
    let ok = false;
    for (const email of emails) {
      const r = await sendEmail({ to: email, subject: mensaje.subject, html: mensaje.html, text: mensaje.text, idempotencyKey: `tributos-${company.id}-${claves.join('_')}-${email}` });
      if (r.status === 'sent') { report.enviados += 1; ok = true; }
      else report.omitidos += 1;
    }
    if (ok) {
      await company.ref.set(
        { avisoTributario: { claves: [...previas, ...claves].slice(-60), actualizadoAt: FieldValue.serverTimestamp() } },
        { merge: true }
      );
    }
  }
  return report;
}

export async function runDailyTaxDeadlineReminders({ now = new Date() }: { now?: Date } = {}) {
  const stateRef = adminDb.collection('system').doc('cron_state');
  const today = hoyEcuador(now);
  const claimed = await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(stateRef);
    if (snap.data()?.taxRemindersLastRun === today) return false;
    tx.set(stateRef, { taxRemindersLastRun: today }, { merge: true });
    return true;
  });
  if (!claimed) return null;
  return sendTaxDeadlineReminders({ now });
}
