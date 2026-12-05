import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { buildRidePdf, parseRide } from '@/lib/ride';
import { readCompanyLogo } from '@/lib/company-logo';
import { escapeHtml, isValidEmail, sendEmail, type EmailResult } from '@/lib/email';

/**
 * Envía al cliente el RIDE (PDF) y el XML autorizado de una factura o nota de crédito.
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

export type EmailDocCollection = 'facturas' | 'notasCredito' | 'notasDebito' | 'retenciones' | 'guiasRemision' | 'liquidacionesCompra';

export async function sendInvoiceEmail(companyId: string, invoiceId: string, options: InvoiceEmailOptions = {}) {
  return sendDocumentEmail(companyId, 'facturas', invoiceId, options);
}

/** Envía el RIDE y el XML autorizado de una factura o de una nota de crédito. */
export async function sendDocumentEmail(
  companyId: string,
  collection: EmailDocCollection,
  invoiceId: string,
  { force = false, to, uid }: InvoiceEmailOptions = {}
): Promise<EmailResult> {
  const esRetencion = collection === 'retenciones';
  const esGuia = collection === 'guiasRemision';
  const esLiquidacion = collection === 'liquidacionesCompra';
  // Retención y liquidación van al proveedor; el resto, al cliente o destinatario.
  const alProveedor = esRetencion || esLiquidacion;
  const esNota = collection === 'notasCredito' || collection === 'notasDebito';
  const esDebito = collection === 'notasDebito';
  const nombreDoc = esLiquidacion ? 'liquidación de compra' : esGuia ? 'guía de remisión' : esRetencion ? 'retención' : esDebito ? 'nota de débito' : esNota ? 'nota de crédito' : 'factura';
  const NombreDoc = esRetencion ? 'Comprobante de retención' : nombreDoc.charAt(0).toUpperCase() + nombreDoc.slice(1);
  const slug = esLiquidacion ? 'liquidacion-compra' : esGuia ? 'guia-remision' : esRetencion ? 'retencion' : esDebito ? 'nota-debito' : esNota ? 'nota-credito' : 'factura';
  const companyRef = adminDb.collection('companies').doc(companyId);
  const invoiceRef = companyRef.collection(collection).doc(invoiceId);
  const [invoiceSnap, firmaSnap, companySnap] = await Promise.all([
    invoiceRef.get(),
    companyRef.collection('config').doc('perfil_firma').get(),
    companyRef.get(),
  ]);
  const invoice = invoiceSnap.data();
  if (!invoice) return { status: 'skipped', reason: `${NombreDoc} no encontrada.` };
  if (String(invoice.estadoSRI || '').toUpperCase() !== 'AUTORIZADO' || typeof invoice.xmlAutorizado !== 'string') {
    return { status: 'skipped', reason: `La ${nombreDoc} todavía no está autorizada por el SRI.` };
  }
  if (!force && invoice.correo?.estado === 'enviado') {
    return { status: 'skipped', reason: `La ${nombreDoc} ya se envió por correo.` };
  }

  const destinatario = String(
    to || (alProveedor ? invoice.proveedorEmail : esGuia ? invoice.destinatarioEmail : invoice.clienteEmail) || ''
  ).trim();
  if (!isValidEmail(destinatario)) {
    const result: EmailResult = {
      status: 'skipped',
      reason: alProveedor
        ? 'El proveedor no tiene un correo válido.'
        : esGuia
          ? 'El destinatario no tiene un correo válido.'
          : 'El cliente no tiene un correo válido.',
    };
    await record(invoiceRef, result, destinatario, uid);
    return result;
  }

  const firma = firmaSnap.data() ?? {};
  const ride = parseRide(invoice.xmlAutorizado);
  const logo = await readCompanyLogo(companyId, firma.logo_pathname);
  const pdf = await buildRidePdf(ride, { logo });
  const emisor = ride.nombreComercial || ride.razonSocial || companySnap.data()?.name || 'Tu proveedor';
  const numero = ride.numero || String(invoice.numero || invoiceId);
  const sustento = ride.retenciones?.[0]?.numero || '';
  const sustentoGuia = ride.guia?.destinatarios[0]?.sustento?.numero;
  const resumen = esLiquidacion
    ? `${emisor} te envía la liquidación de compra electrónica ${numero} por USD ${ride.importeTotal}, que respalda lo que te compró. Está autorizada por el SRI.`
    : esGuia
    ? `${emisor} te envía la guía de remisión electrónica ${numero} del traslado que inicia el ${ride.guia?.fechaIni ?? ''}${sustentoGuia ? ` (factura ${sustentoGuia})` : ''}. Está autorizada por el SRI.`
    : esRetencion
    ? `${emisor} te envía el comprobante de retención electrónico ${numero} por USD ${ride.importeTotal} sobre tu factura ${sustento}. Está autorizado por el SRI.`
    : esNota
      ? `${emisor} te envía la ${nombreDoc} electrónica ${numero} por USD ${ride.importeTotal}, que modifica la factura ${ride.docModificado?.numero || ''}. Está autorizada por el SRI.`
      : `${emisor} te envía la factura electrónica ${numero} por USD ${ride.importeTotal}, autorizada por el SRI.`;

  const result = await sendEmail({
    to: destinatario,
    subject: `${NombreDoc} ${numero} de ${emisor}`,
    text: [
      `Hola ${ride.comprador.razonSocial || ''},`,
      '',
      resumen,
      `Número de autorización: ${ride.autorizacion.numero}`,
      '',
      'Adjuntamos el RIDE (PDF) y el comprobante electrónico (XML). Guarda el XML: es el documento con validez tributaria.',
      '',
      'Enviado con ContabFlow.',
    ].join('\n'),
    html: `<div style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;font-size:14px;line-height:1.5">
<p>Hola ${escapeHtml(ride.comprador.razonSocial)},</p>
<p>${
   esLiquidacion
     ? `<strong>${escapeHtml(emisor)}</strong> te envía la liquidación de compra electrónica <strong>${escapeHtml(numero)}</strong> por <strong>USD ${escapeHtml(ride.importeTotal)}</strong>, que respalda lo que te compró. Está autorizada por el SRI.`
     : esGuia
     ? `<strong>${escapeHtml(emisor)}</strong> te envía la guía de remisión electrónica <strong>${escapeHtml(numero)}</strong> del traslado que inicia el ${escapeHtml(ride.guia?.fechaIni)}${sustentoGuia ? ` (factura ${escapeHtml(sustentoGuia)})` : ''}. Está autorizada por el SRI.`
     : esRetencion
     ? `<strong>${escapeHtml(emisor)}</strong> te envía el comprobante de retención electrónico <strong>${escapeHtml(numero)}</strong> por <strong>USD ${escapeHtml(ride.importeTotal)}</strong> sobre tu factura ${escapeHtml(sustento)}. Está autorizado por el SRI.`
     : `<strong>${escapeHtml(emisor)}</strong> te envía la ${nombreDoc} electrónica <strong>${escapeHtml(numero)}</strong> por <strong>USD ${escapeHtml(ride.importeTotal)}</strong>${esNota ? `, que modifica la factura ${escapeHtml(ride.docModificado?.numero)}` : ''}. Está autorizada por el SRI.`
 }</p>
<p style="font-size:12px;color:#475569">Número de autorización: ${escapeHtml(ride.autorizacion.numero)}</p>
<p>Adjuntamos el RIDE (PDF) y el comprobante electrónico (XML). Guarda el XML: es el documento con validez tributaria.</p>
<p style="font-size:12px;color:#64748b">Enviado con ContabFlow.</p>
</div>`,
    attachments: [
      { filename: `RIDE-${slug}-${numero}.pdf`, content: pdf, contentType: 'application/pdf' },
      {
        filename: `${slug}-${numero}.xml`,
        content: Buffer.from(invoice.xmlAutorizado, 'utf8'),
        contentType: 'application/xml',
      },
    ],
    // Las respuestas del cliente van a la empresa emisora, no a ContabFlow.
    replyTo: [firma.email, companySnap.data()?.email].find(isValidEmail) as string | undefined,
    // Un mismo envío automático no se duplica si se reintenta; un reenvío manual es otro envío.
    idempotencyKey: force ? undefined : `${slug}-${companyId}-${invoiceId}`,
  });

  await record(invoiceRef, result, destinatario, uid);
  if (result.status === 'error') console.warn('Correo de factura rechazado:', result.error);
  if (result.status === 'sent') {
    await companyRef.collection('auditoria').add({
      userId: uid || 'sistema',
      userName: uid ? 'Usuario' : 'Envío automático',
      action: 'ENVIAR',
      module: esLiquidacion ? 'Liquidaciones de compra' : esGuia ? 'Guías de remisión' : esRetencion ? 'Retenciones' : esDebito ? 'Notas de Débito' : esNota ? 'Notas de credito' : 'Facturación',
      description: `Envió la ${nombreDoc} ${numero} por correo a ${destinatario}.`,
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

/** Igual que sendInvoiceEmailSafely, para notas de crédito. */
export async function sendCreditNoteEmailSafely(companyId: string, notaId: string) {
  try {
    return await sendDocumentEmail(companyId, 'notasCredito', notaId);
  } catch (error) {
    console.error('No se pudo enviar la nota de crédito por correo:', (error as Error).message);
    return { status: 'error', error: (error as Error).message } as EmailResult;
  }
}

export async function sendGuideEmailSafely(companyId: string, guiaId: string) {
  try {
    return await sendDocumentEmail(companyId, 'guiasRemision', guiaId);
  } catch (error) {
    console.error('No se pudo enviar la guía de remisión por correo:', (error as Error).message);
    return { status: 'error', error: (error as Error).message } as EmailResult;
  }
}
