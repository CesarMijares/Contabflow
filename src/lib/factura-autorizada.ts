import { FieldValue } from 'firebase-admin/firestore';
import { NextRequest } from 'next/server';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { consultarAutorizacion } from '@/lib/sri';

export class HttpError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

/**
 * Devuelve el XML autorizado de una factura o nota de crédito para el RIDE o la descarga.
 * Si la factura se autorizó antes de que ContabFlow lo guardara, lo consulta al SRI
 * con la clave de acceso y lo guarda para la próxima vez.
 */
export async function obtenerXmlAutorizado(
  request: NextRequest,
  invoiceId: string,
  collection: 'facturas' | 'notasCredito' | 'notasDebito' | 'retenciones' | 'guiasRemision' | 'liquidacionesCompra' = 'facturas'
) {
  const esNota = collection !== 'facturas';
  const etiqueta =
    collection === 'liquidacionesCompra' ? 'liquidación de compra' : collection === 'guiasRemision' ? 'guía de remisión' : collection === 'retenciones' ? 'retención' : collection === 'notasDebito' ? 'nota de débito' : esNota ? 'nota de crédito' : 'factura';
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw new HttpError('No autorizado.', 401);
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);

  const companyId = String(request.nextUrl.searchParams.get('companyId') || '').trim();
  if (!companyId || !invoiceId) throw new HttpError('companyId e invoiceId son obligatorios.', 400);

  await requireCompanyRole(
    companyId,
    decoded.uid,
    ['owner', 'admin', 'accountant', 'contador'],
    esNota ? 'Tu rol no permite consultar notas.' : 'Tu rol no permite consultar facturas.'
  );
  await requireCompanyPlan(companyId, 'basic', esNota ? 'Notas' : 'Facturacion', 'descargar comprobantes');

  const companyRef = adminDb.collection('companies').doc(companyId);
  const invoiceRef = companyRef.collection(collection).doc(invoiceId);
  const snap = await invoiceRef.get();
  if (!snap.exists) throw new HttpError(`${etiqueta.charAt(0).toUpperCase()}${etiqueta.slice(1)} no encontrada.`, 404);
  const invoice = snap.data() ?? {};

  if (String(invoice.estadoSRI || '').toUpperCase() !== 'AUTORIZADO') {
    throw new HttpError(`La ${etiqueta} todavía no está autorizada por el SRI.`, 409);
  }

  let xml = typeof invoice.xmlAutorizado === 'string' ? invoice.xmlAutorizado : '';
  if (!xml) {
    if (!invoice.claveAcceso) throw new HttpError(`La ${etiqueta} no tiene clave de acceso.`, 409);
    // El dígito 24 de la clave de acceso indica el ambiente (1 pruebas, 2 producción).
    const ambiente = String(invoice.claveAcceso).charAt(23) === '2' ? 'produccion' : 'pruebas';
    const resultado = await consultarAutorizacion({ accessKey: String(invoice.claveAcceso), environment: ambiente, intentos: 1 });
    if (!resultado.xmlAutorizado) {
      throw new HttpError(`El SRI no devolvió el comprobante autorizado (${resultado.estado}).`, 502);
    }
    xml = resultado.xmlAutorizado;
    await invoiceRef.update({ xmlAutorizado: xml, updatedAt: FieldValue.serverTimestamp() });
  }

  return { xml, companyId, numero: String(invoice.numero || invoiceId), claveAcceso: String(invoice.claveAcceso || '') };
}
