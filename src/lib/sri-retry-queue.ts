import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { sendToSri } from '@/lib/sri';
import { ambienteDeClave } from '@/lib/sri-environment';
import { onInvoiceAuthorizedSafely, onInvoiceRejectedSafely } from '@/lib/invoice-authorized';
import { onCreditNoteAuthorizedSafely } from '@/lib/credit-note-authorized';
import { onDebitNoteAuthorizedSafely } from '@/lib/debit-note-authorized';
import { onWithholdingAuthorizedSafely, releaseWithholdingClaim } from '@/lib/withholding-authorized';
import { sendGuideEmailSafely } from '@/lib/invoice-email';
import { onSettlementAuthorizedSafely, releaseSettlementClaim } from '@/lib/purchase-settlement-authorized';

/**
 * Cola de reintentos de comprobantes (facturas y notas de crédito) que el SRI no
 * respondió o dejó en proceso.
 *
 * - Al emitir, si el SRI queda en un estado transitorio, la factura entra a la cola
 *   (sri_retry_queue/{companyId__invoiceId}) con su próximo intento.
 * - Un proceso programado (/api/cron/sri-reintentos) toma las vencidas y reenvía el
 *   MISMO XML firmado con la misma clave de acceso: no consume otro secuencial.
 * - Espera creciente entre intentos; tras el último, la factura queda marcada
 *   "requiere revisión" y se avisa a la empresa.
 */

export const RETRYABLE_SRI_STATES = ['PENDIENTE', 'EN PROCESO', 'RECIBIDA', 'SIN_CONEXION'];

/** Minutos de espera antes de cada intento (8 intentos ≈ 2 días). */
export const SRI_RETRY_BACKOFF_MINUTES = [5, 15, 30, 60, 180, 360, 720, 1440];

const QUEUE = 'sri_retry_queue';
const LOCK_MINUTES = 5;

export const isRetryableSriState = (estado: unknown) =>
  RETRYABLE_SRI_STATES.includes(String(estado ?? '').toUpperCase());

/** Subcolección de la empresa donde vive el comprobante. */
export type SriDocCollection = 'facturas' | 'notasCredito' | 'notasDebito' | 'retenciones' | 'guiasRemision' | 'liquidacionesCompra';

const DOC_LABEL: Record<SriDocCollection, string> = {
  facturas: 'factura',
  notasCredito: 'nota de crédito',
  notasDebito: 'nota de débito',
  retenciones: 'retención',
  guiasRemision: 'guía de remisión',
  liquidacionesCompra: 'liquidación de compra',
};
const DOC_MODULE: Record<SriDocCollection, { modulo: string; pantalla: string; href: string }> = {
  facturas: { modulo: 'Facturación', pantalla: 'Facturación', href: '/facturacion' },
  notasCredito: { modulo: 'Notas de credito', pantalla: 'Notas de crédito', href: '/notas-credito' },
  notasDebito: { modulo: 'Notas de Débito', pantalla: 'Notas de débito', href: '/notas-debito' },
  retenciones: { modulo: 'Retenciones', pantalla: 'Retenciones', href: '/retenciones' },
  guiasRemision: { modulo: 'Guías de remisión', pantalla: 'Guías de remisión', href: '/guias-remision' },
  liquidacionesCompra: { modulo: 'Liquidaciones de compra', pantalla: 'Liquidaciones de compra', href: '/liquidaciones-compra' },
};

const queueId = (companyId: string, docId: string, collection: SriDocCollection = 'facturas') =>
  collection === 'facturas' ? `${companyId}__${docId}` : `${companyId}__${collection}__${docId}`;
const docRefOf = (companyId: string, docId: string, collection: SriDocCollection) =>
  adminDb.collection('companies').doc(companyId).collection(collection).doc(docId);
const minutesFrom = (base: number, minutes: number) => Timestamp.fromMillis(base + minutes * 60_000);

type SendToSri = typeof sendToSri;

/** Programa (o reprograma) el reintento según el número de intentos ya hechos. */
export async function scheduleSriRetry(
  companyId: string,
  invoiceId: string,
  {
    attempts = 0,
    estado = '',
    now = Date.now(),
    collection = 'facturas',
  }: { attempts?: number; estado?: string; now?: number; collection?: SriDocCollection } = {}
) {
  const wait = SRI_RETRY_BACKOFF_MINUTES[Math.min(attempts, SRI_RETRY_BACKOFF_MINUTES.length - 1)];
  const nextAttemptAt = minutesFrom(now, wait);
  await adminDb.collection(QUEUE).doc(queueId(companyId, invoiceId, collection)).set(
    {
      companyId,
      invoiceId,
      collection,
      attempts,
      lastEstado: estado,
      nextAttemptAt,
      lockedUntil: Timestamp.fromMillis(0),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
  await docRefOf(companyId, invoiceId, collection).set(
    { sriReintento: { intentos: attempts, proximo: nextAttemptAt } },
    { merge: true }
  );
  return nextAttemptAt;
}

/** Saca la factura de la cola (autorizada, rechazada o revisada a mano). */
export async function clearSriRetry(companyId: string, invoiceId: string, collection: SriDocCollection = 'facturas') {
  await adminDb.collection(QUEUE).doc(queueId(companyId, invoiceId, collection)).delete();
  // update (no set): si el comprobante ya no existe, no se vuelve a crear.
  await docRefOf(companyId, invoiceId, collection)
    .update({ sriReintento: FieldValue.delete() })
    .catch(() => undefined);
}

/** Tras emitir o reintentar a mano: deja la cola coherente con el estado del SRI. */
export async function syncSriRetryAfterEmission(
  companyId: string,
  invoiceId: string,
  estado: string,
  collection: SriDocCollection = 'facturas'
) {
  if (isRetryableSriState(estado)) {
    const queued = await adminDb.collection(QUEUE).doc(queueId(companyId, invoiceId, collection)).get();
    const attempts = queued.exists ? Number(queued.data()?.attempts ?? 0) : 0;
    await scheduleSriRetry(companyId, invoiceId, { attempts, estado, collection });
  } else {
    await clearSriRetry(companyId, invoiceId, collection);
  }
}

async function notifyCompany(companyId: string, title: string, description: string, href = '/facturacion') {
  await adminDb.collection('companies').doc(companyId).collection('notifications').add({
    title,
    description,
    href,
    severity: 'warning',
    isActive: true,
    readBy: [],
    createdAt: FieldValue.serverTimestamp(),
  });
}

/** Reserva un elemento de la cola para que dos ejecuciones no lo procesen a la vez. */
async function claim(ref: FirebaseFirestore.DocumentReference, now: number) {
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const data = snap.data() as Record<string, any>;
    const due = (data.nextAttemptAt as Timestamp | undefined)?.toMillis?.() ?? 0;
    const locked = (data.lockedUntil as Timestamp | undefined)?.toMillis?.() ?? 0;
    if (due > now || locked > now) return null;
    tx.update(ref, { lockedUntil: minutesFrom(now, LOCK_MINUTES) });
    return data;
  });
}

export type SriRetryOutcome =
  | 'autorizada'
  | 'reprogramada'
  | 'rechazada'
  | 'agotada'
  | 'descartada';

export type SriRetryReport = {
  procesadas: number;
  resultados: Record<SriRetryOutcome, number>;
  detalle: { companyId: string; invoiceId: string; resultado: SriRetryOutcome; estado?: string }[];
};

export async function processSriRetryQueue({
  now = Date.now(),
  limit = 20,
  deadlineMs = 50_000,
  send = sendToSri,
}: { now?: number; limit?: number; deadlineMs?: number; send?: SendToSri } = {}): Promise<SriRetryReport> {
  const startedAt = Date.now();
  const report: SriRetryReport = {
    procesadas: 0,
    resultados: { autorizada: 0, reprogramada: 0, rechazada: 0, agotada: 0, descartada: 0 },
    detalle: [],
  };
  const record = (companyId: string, invoiceId: string, resultado: SriRetryOutcome, estado?: string) => {
    report.procesadas += 1;
    report.resultados[resultado] += 1;
    report.detalle.push({ companyId, invoiceId, resultado, estado });
  };

  const due = await adminDb
    .collection(QUEUE)
    .where('nextAttemptAt', '<=', Timestamp.fromMillis(now))
    .orderBy('nextAttemptAt')
    .limit(limit)
    .get();

  for (const item of due.docs) {
    if (Date.now() - startedAt > deadlineMs) break;
    const claimed = await claim(item.ref, now);
    if (!claimed) continue;

    const companyId = String(claimed.companyId);
    const invoiceId = String(claimed.invoiceId);
    const collection: SriDocCollection = ['notasCredito', 'notasDebito', 'retenciones', 'guiasRemision', 'liquidacionesCompra'].includes(claimed.collection)
      ? claimed.collection
      : 'facturas';
    const etiqueta = DOC_LABEL[collection];
    const { modulo, pantalla, href } = DOC_MODULE[collection];
    const attempts = Number(claimed.attempts ?? 0) + 1;
    const companyRef = adminDb.collection('companies').doc(companyId);
    const invoiceRef = companyRef.collection(collection).doc(invoiceId);
    const [invoiceSnap, firmaSnap] = await Promise.all([
      invoiceRef.get(),
      companyRef.collection('config').doc('perfil_firma').get(),
    ]);
    const invoice = invoiceSnap.data() as Record<string, any> | undefined;

    if (
      !invoice ||
      String(invoice.estadoSRI || '').toUpperCase() === 'AUTORIZADO' ||
      !invoice.claveAcceso ||
      typeof invoice.xmlFirmado !== 'string' ||
      !isRetryableSriState(invoice.estadoSRI)
    ) {
      await clearSriRetry(companyId, invoiceId, collection);
      record(companyId, invoiceId, 'descartada', invoice?.estadoSRI);
      continue;
    }

    // El ambiente sale de la clave de acceso: si la empresa cambió de ambiente después
    // de emitir, el reintento va al mismo SRI donde se firmó el comprobante.
    const environment =
      ambienteDeClave(invoice.claveAcceso) ?? (firmaSnap.data()?.ambiente === 'produccion' ? 'produccion' : 'pruebas');
    let result: Awaited<ReturnType<SendToSri>>;
    try {
      result = await send({ signedXml: invoice.xmlFirmado, accessKey: String(invoice.claveAcceso), environment });
    } catch (error) {
      result = {
        ok: false as const,
        estado: 'SIN_CONEXION',
        mensajes: [`No se pudo consultar al SRI: ${error instanceof Error ? error.message : String(error)}`],
        rawRecepcion: '',
      };
    }

    await invoiceRef.update({
      // Las notas de crédito usan estados en minúscula; facturas y notas de débito, en mayúscula.
      estado: result.ok
        ? collection === 'notasCredito' ? 'emitida' : 'Emitida'
        : invoice.estado ?? (collection === 'notasCredito' ? 'borrador' : 'Borrador'),
      estadoSRI: result.estado,
      sriMensajes: result.mensajes,
      numeroAutorizacion: 'numeroAutorizacion' in result ? result.numeroAutorizacion ?? null : null,
      fechaAutorizacion: 'fechaAutorizacion' in result ? result.fechaAutorizacion ?? null : null,
      xmlAutorizado: 'xmlAutorizado' in result ? result.xmlAutorizado ?? null : null,
      updatedAt: FieldValue.serverTimestamp(),
    });

    const numero = String(invoice.numero || invoiceId);
    if (result.ok) {
      await clearSriRetry(companyId, invoiceId, collection);
      await companyRef.collection('auditoria').add({
        userId: 'sistema',
        userName: 'Reintento automático SRI',
        action: 'EMITIR',
        module: modulo,
        description: `La ${etiqueta} ${numero} quedó AUTORIZADA en el reintento automático ${attempts}.`,
        createdAt: FieldValue.serverTimestamp(),
      });
      if (collection === 'notasCredito') await onCreditNoteAuthorizedSafely(companyId, invoiceId);
      else if (collection === 'notasDebito') await onDebitNoteAuthorizedSafely(companyId, invoiceId);
      else if (collection === 'retenciones') await onWithholdingAuthorizedSafely(companyId, invoiceId);
      else if (collection === 'guiasRemision') await sendGuideEmailSafely(companyId, invoiceId);
      else if (collection === 'liquidacionesCompra') await onSettlementAuthorizedSafely(companyId, invoiceId);
      else await onInvoiceAuthorizedSafely(companyId, invoiceId);
      record(companyId, invoiceId, 'autorizada', result.estado);
    } else if (!isRetryableSriState(result.estado)) {
      await clearSriRetry(companyId, invoiceId, collection);
      if (collection === 'facturas') await onInvoiceRejectedSafely(companyId, invoiceId);
      if (collection === 'retenciones') await releaseWithholdingClaim(companyId, String(invoice.compraId || ''), invoiceId);
      if (collection === 'liquidacionesCompra') await releaseSettlementClaim(companyId, String(invoice.compraId || ''), invoiceId);
      await notifyCompany(
        companyId,
        `El SRI no autorizó la ${etiqueta} ${numero}`,
        `Estado ${result.estado}. Revisa los mensajes del SRI en ${pantalla} y corrige antes de volver a emitir.`,
        href
      );
      record(companyId, invoiceId, 'rechazada', result.estado);
    } else if (attempts >= SRI_RETRY_BACKOFF_MINUTES.length) {
      await clearSriRetry(companyId, invoiceId, collection);
      await invoiceRef.set({ sriRequiereRevision: true }, { merge: true });
      await notifyCompany(
        companyId,
        `La ${etiqueta} ${numero} sigue sin respuesta del SRI`,
        `Se intentó ${attempts} veces en unos dos días. Revísala en ${pantalla} o consulta el comprobante en el portal del SRI.`,
        href
      );
      record(companyId, invoiceId, 'agotada', result.estado);
    } else {
      await scheduleSriRetry(companyId, invoiceId, { attempts, estado: result.estado, now, collection });
      record(companyId, invoiceId, 'reprogramada', result.estado);
    }
  }

  return report;
}
