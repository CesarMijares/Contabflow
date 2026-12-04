import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { hoyEcuador } from '@/lib/fecha-ecuador';

/**
 * Avisos de vencimiento de la firma electrónica (.p12).
 *
 * La fecha de vigencia se guarda en companies/{id}/config/perfil_firma.fecha_vigencia
 * (AAAA-MM-DD, hora de Ecuador) cuando el certificado se verifica al guardar.
 * Una vez al día se revisa cada empresa y se avisa al cruzar 30, 15, 7 y 1 días antes
 * y el día que vence. Cada umbral se avisa una sola vez por certificado.
 */

export const CERT_EXPIRY_THRESHOLDS = [30, 15, 7, 1, 0] as const;

const DAY_MS = 86_400_000;

/** Días enteros (calendario de Ecuador) desde hoy hasta la fecha de vigencia. */
export function daysUntil(fechaVigencia: string, now = new Date()) {
  const hoy = Date.parse(`${hoyEcuador(now)}T00:00:00Z`);
  const vence = Date.parse(`${fechaVigencia.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(vence)) return null;
  return Math.round((vence - hoy) / DAY_MS);
}

/** Umbral alcanzado (el más bajo que ya se cruzó), o null si faltan más de 30 días. */
export function thresholdFor(dias: number) {
  if (dias < 0) return -1; // ya vencido
  let reached: number | null = null;
  for (const threshold of CERT_EXPIRY_THRESHOLDS) if (dias <= threshold) reached = threshold;
  return reached;
}

function message(dias: number, fechaVigencia: string) {
  if (dias < 0) {
    return {
      title: 'Tu firma electrónica venció',
      description: `El certificado venció el ${fechaVigencia}. No podrás emitir comprobantes al SRI hasta subir uno vigente en Configuración fiscal.`,
      severity: 'critical',
    };
  }
  if (dias === 0) {
    return {
      title: 'Tu firma electrónica vence hoy',
      description: `El certificado vence hoy (${fechaVigencia}). Renuévalo y súbelo en Configuración fiscal para seguir emitiendo.`,
      severity: 'critical',
    };
  }
  return {
    title: `Tu firma electrónica vence en ${dias} día${dias === 1 ? '' : 's'}`,
    description: `El certificado vence el ${fechaVigencia}. Renuévalo con tu entidad certificadora y súbelo en Configuración fiscal antes de esa fecha para no interrumpir la facturación.`,
    severity: dias <= 7 ? 'critical' : 'warning',
  };
}

export type CertExpiryReport = { revisadas: number; avisos: number; detalle: { companyId: string; dias: number }[] };

export async function checkCertificateExpiries({ now = new Date() }: { now?: Date } = {}): Promise<CertExpiryReport> {
  const report: CertExpiryReport = { revisadas: 0, avisos: 0, detalle: [] };
  const companies = await adminDb.collection('companies').select().get();

  for (const company of companies.docs) {
    const firmaRef = company.ref.collection('config').doc('perfil_firma');
    const firmaSnap = await firmaRef.get();
    const firma = firmaSnap.data();
    const fechaVigencia = typeof firma?.fecha_vigencia === 'string' ? firma.fecha_vigencia : '';
    if (!fechaVigencia) continue;
    report.revisadas += 1;

    const dias = daysUntil(fechaVigencia, now);
    if (dias === null) continue;
    const threshold = thresholdFor(dias);
    if (threshold === null) continue;

    const previo = firma?.aviso_vencimiento as { fecha_vigencia?: string; umbral?: number } | undefined;
    // Ya se avisó este umbral (o uno más bajo) para este mismo certificado.
    if (previo?.fecha_vigencia === fechaVigencia && typeof previo.umbral === 'number' && previo.umbral <= threshold) {
      continue;
    }

    const texto = message(dias, fechaVigencia);
    await company.ref.collection('notifications').add({
      ...texto,
      href: '/configuracion-fiscal',
      isActive: true,
      readBy: [],
      kind: 'firma-vencimiento',
      createdAt: FieldValue.serverTimestamp(),
    });
    await firmaRef.set(
      { aviso_vencimiento: { fecha_vigencia: fechaVigencia, umbral: threshold, avisado_at: now.toISOString() } },
      { merge: true }
    );
    report.avisos += 1;
    report.detalle.push({ companyId: company.id, dias });
  }

  return report;
}

/**
 * Ejecuta la revisión como máximo una vez por día de Ecuador, aunque el cron
 * se llame cada 15 minutos.
 */
export async function runDailyCertificateCheck({ now = new Date() }: { now?: Date } = {}) {
  const stateRef = adminDb.collection('system').doc('cron_state');
  const today = hoyEcuador(now);
  const claimed = await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(stateRef);
    if (snap.data()?.certExpiryLastRun === today) return false;
    tx.set(stateRef, { certExpiryLastRun: today }, { merge: true });
    return true;
  });
  if (!claimed) return null;
  return checkCertificateExpiries({ now });
}
