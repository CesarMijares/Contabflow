import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { sendDocumentEmail } from '@/lib/invoice-email';
import { TIPO_COMPROBANTE_LIQUIDACION } from '@/lib/purchase-settlement';

/**
 * Cuando el SRI autoriza una liquidación de compra, la compra queda respaldada por ella:
 * toma su número, su autorización y el tipo de comprobante 03. Idempotente.
 * No hay asiento ni movimiento de inventario: la compra ya los registró.
 */
export async function linkSettlementToPurchase(companyId: string, liquidacionId: string) {
  const companyRef = adminDb.collection('companies').doc(companyId);
  const liqRef = companyRef.collection('liquidacionesCompra').doc(liquidacionId);
  return adminDb.runTransaction(async (tx) => {
    const liq = (await tx.get(liqRef)).data();
    if (!liq) return { vinculada: false, motivo: 'Liquidación no encontrada.' };
    const compraRef = companyRef.collection('compras').doc(String(liq.compraId));
    const compra = (await tx.get(compraRef)).data();
    if (!compra) return { vinculada: false, motivo: 'La compra ya no existe.' };
    if (compra.liquidacionId === liquidacionId) return { vinculada: true };
    tx.update(compraRef, {
      numeroDocumentoAnterior: compra.numeroDocumento ?? null,
      numeroDocumento: liq.numero,
      tipoComprobante: TIPO_COMPROBANTE_LIQUIDACION,
      autorizacionProveedor: String(liq.numeroAutorizacion || liq.claveAcceso || ''),
      liquidacionId,
      liquidacionNumero: liq.numero,
      liquidacionEnCursoId: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.update(liqRef, { compraVinculada: true, updatedAt: FieldValue.serverTimestamp() });
    return { vinculada: true };
  });
}

export async function onSettlementAuthorizedSafely(companyId: string, liquidacionId: string) {
  let compra: { vinculada: boolean; motivo?: string } = { vinculada: false };
  try {
    compra = await linkSettlementToPurchase(companyId, liquidacionId);
  } catch (error) {
    console.error('No se pudo vincular la liquidación con la compra:', (error as Error).message);
    await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('liquidacionesCompra')
      .doc(liquidacionId)
      .set({ compraError: (error as Error).message.slice(0, 300) }, { merge: true })
      .catch(() => undefined);
  }
  let correo = null;
  try {
    correo = await sendDocumentEmail(companyId, 'liquidacionesCompra', liquidacionId);
  } catch (error) {
    console.error('No se pudo enviar la liquidación por correo:', (error as Error).message);
  }
  return { compra, correo };
}

/** Libera la compra si la liquidación en curso fue rechazada o eliminada. */
export async function releaseSettlementClaim(companyId: string, compraId: string, liquidacionId: string) {
  if (!compraId) return;
  const compraRef = adminDb.collection('companies').doc(companyId).collection('compras').doc(compraId);
  await adminDb
    .runTransaction(async (tx) => {
      const compra = (await tx.get(compraRef)).data();
      if (compra?.liquidacionEnCursoId === liquidacionId) {
        tx.update(compraRef, { liquidacionEnCursoId: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() });
      }
    })
    .catch((error) => console.warn('No se pudo liberar la compra de la liquidación:', (error as Error).message));
}
