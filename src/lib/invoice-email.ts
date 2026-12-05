import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { buildRidePdf, parseRide } from '@/lib/ride';
import { readCompanyLogo } from '@/lib/company-logo';
import { escapeHtml, isValidEmail, sendEmail, type EmailResult } from '@/lib/email';

/**
 * Envía al cliente el RIDE (PDF) y el XML autorizado de una factura.
 *
 * - Automático: al quedar AUTORIZADA (emisión o reintento). Si ya se envió, no repite.
 * - Manual: botón "Enviar por correo" (reenvía, opcionalmente a otro correo).
 * Un fallo de correo nunca deshace ni bloquea la emisión: queda registrado en la factura
 * (correo.estado) para reenviarlo.
 */

export type InvoiceEmailOptions = {
  /** Reenviar aunque ya se haya enviado. */
  force?: boolean;
  /** Otro destinatario (solo envío manual). */
  to?: string;
  uid?: string;
};

export async function sendInvoiceEmail(
  companyId: string,
  invoiceId: string,
  { force = false, to, uid }: InvoiceEmailOptions = {}
): Promise<EmailResult> {
  const companyRef = adminDb.collection('companies').doc(companyId);
  const invoiceRef = companyRef.collection('facturas').doc(invoiceId);
  const [invoiceSnap, firmaSnap, companySnap] = await Promise.all([
    invoiceRef.get(),
    companyRef.collection('config').doc('perfil_firma').get(),
    companyRef.get(),
  ]);
  const invoice = invoiceSnap.data();
  if (!invoice) return { status: 'skipped', reason: 'Factura no encontrada.' };
  if (String(invoice.estadoSRI || '').toUpperCase() !== 'AUTORIZADO' || typeof invoice.xmlAutorizado !== 'string') {
    return { status: 'skipped', reason: 'La factura todavía no está autorizada por el SRI.' };
  }
  if (!force && invoice.correo?.estado === 'enviado') {
    return { status: 'skipped', reason: 'La factura ya se envió por correo.' };
  }

  const destinatario = String(to || invoice.clienteEmail || '').trim();
  if (!isValidEmail(destinatario)) {
    const result: EmailResult = { status: 'skipped', reason: 'El cliente no tiene un correo válido.' };
    await record(invoiceRef, result, destinatario, uid);
    return result;
  }

  const firma = firmaSnap.data() ?? {};
  const ride = parseRide(invoice.xmlAutorizado);
  const logo = await readCompanyLogo(companyId, firma.logo_pathname);
  const pdf = await buildRidePdf(ride, { logo });
  const emisor = ride.nombreComercial || ride.razonSocial || companySnap.data()?.name || 'Tu proveedor';
  const numero = ride.numero || String(invoice.numero || invoiceId);

  const result = await sendEmail({
    to: destinatario,
    subject: `Factura ${numero} de ${emisor}`,
    text: [
      `Hola ${ride.comprador.razonSocial || ''},`,
      '',
      `${emisor} te envía la factura electrónica ${numero} por USD ${ride.importeTotal}, autorizada por el SRI.`,
      `Número de autorización: ${ride.autorizacion.numero}`,
      '',
      'Adjuntamos el RIDE (PDF) y el comprobante electrónico (XML). Guarda el XML: es el documento con validez tributaria.',
      '',
      'Enviado con ContabFlow.',
    ].join('\n'),
    html: `<div style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;font-size:14px;line-height:1.5">
<p>Hola ${escapeHtml(ride.comprador.razonSocial)},</p>
<p><strong>${escapeHtml(emisor)}</strong> te envía la factura electrónica <strong>${escapeHtml(numero)}</strong> por <strong>USD ${escapeHtml(ride.importeTotal)}</strong>, autorizada por el SRI.</p>
<p style="font-size:12px;color:#475569">Número de autorización: ${escapeHtml(ride.autorizacion.numero)}</p>
<p>Adjuntamos el RIDE (PDF) y el comprobante electrónico (XML). Guarda el XML: es el documento con validez tributaria.</p>
<p style="font-size:12px;color:#64748b">Enviado con ContabFlow.</p>
</div>`,
    attachments: [
      { filename: `RIDE-factura-${numero}.pdf`, content: pdf, contentType: 'application/pdf' },
      { filename: `factura-${numero}.xml`, content: Buffer.from(invoice.xmlAutorizado, 'utf8'), contentType: 'application/xml' },
    ],
    // Las respuestas del cliente van a la empresa emisora, no a ContabFlow.
    replyTo: [firma.email, companySnap.data()?.email].find(isValidEmail) as string | undefined,
    // Un mismo envío automático no se duplica si se reintenta; un reenvío manual es otro envío.
    idempotencyKey: force ? undefined : `factura-${companyId}-${invoiceId}`,
  });

  await record(invoiceRef, result, destinatario, uid);
  if (result.status === 'error') console.warn('Correo de factura rechazado:', result.error);
  if (result.status === 'sent') {
    await companyRef.collection('auditoria').add({
      userId: uid || 'sistema',
      userName: uid ? 'Usuario' : 'Envío automático',
      action: 'ENVIAR',
      module: 'Facturación',
      description: `Envió la factura ${numero} por correo a ${destinatario}.`,
      createdAt: FieldValue.serverTimestamp(),
    });
  }
  return result;
}

async function record(
  invoiceRef: FirebaseFirestore.DocumentReference,
  result: EmailResult,
  destinatario: string,
  uid?: string
) {
  await invoiceRef.set(
    {
      correo: {
        estado: result.status === 'sent' ? 'enviado' : result.status === 'error' ? 'error' : 'omitido',
        destinatario,
        detalle: result.status === 'sent' ? null : result.status === 'error' ? result.error.slice(0, 300) : result.reason,
        resendId: result.status === 'sent' ? result.id : null,
        at: new Date().toISOString(),
        por: uid || 'sistema',
      },
    },
    { merge: true }
  );
}

/** Para llamar tras una autorización: nunca lanza. */
export async function sendInvoiceEmailSafely(companyId: string, invoiceId: string) {
  try {
    return await sendInvoiceEmail(companyId, invoiceId);
  } catch (error) {
    console.error('No se pudo enviar la factura por correo:', (error as Error).message);
    return { status: 'error', error: (error as Error).message } as EmailResult;
  }
}
