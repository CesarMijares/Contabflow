import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { requireActiveSession } from '@/lib/session-guard';
import { OPENING_DOC_BLOCKED, isOpeningDocument } from '@/lib/opening-documents';

type Params = { params: Promise<{ compraId: string }> };

const readString = (value: unknown) => String(value ?? '').trim();
const normalizeDocumentNumber = (value: unknown) => readString(value).slice(0, 18);

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const isConsumerFinal = (value: unknown) => {
  const text = normalize(readString(value));
  return text.includes('consumidor final') || text === '9999999999999';
};

export async function POST(request: NextRequest, { params }: Params) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    await requireActiveSession(request, decoded.uid);
    const { compraId } = await params;
    const body = await request.json().catch(() => ({}));

    const companyId = readString(body.companyId);
    const numeroDocumento = normalizeDocumentNumber(body.numeroDocumento);
    const proveedorNombre = readString(body.proveedorNombre);
    const proveedorRuc = readString(body.proveedorRuc);
    const fecha = readString(body.fecha);
    const reason = readString(body.reason);

    if (!companyId || !compraId) {
      return NextResponse.json({ error: 'companyId y compraId son obligatorios.' }, { status: 400 });
    }

    if (!numeroDocumento || !proveedorNombre || !proveedorRuc || !fecha) {
      return NextResponse.json(
        { error: 'Nuevo documento, proveedor, RUC y fecha son obligatorios.' },
        { status: 400 }
      );
    }

    if (!/^\d{13}$/.test(proveedorRuc)) {
      return NextResponse.json({ error: 'El RUC del documento corregido debe tener 13 dígitos.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite corregir documentos de compra.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Compras', 'corregir documentos de compra');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const compraRef = companyRef.collection('compras').doc(compraId);
    const compraSnap = await compraRef.get();

    if (!compraSnap.exists) {
      return NextResponse.json({ error: 'Compra no encontrada.' }, { status: 404 });
    }

    const compra = compraSnap.data() || {};
    if (isOpeningDocument(compra)) return NextResponse.json({ error: OPENING_DOC_BLOCKED }, { status: 400 });
    const status = normalize(readString(compra.estado));
    if (status.includes('anulad')) {
      return NextResponse.json({ error: 'No se puede corregir una compra anulada.' }, { status: 400 });
    }

    const originalSnapshot = {
      proveedorId: compra.proveedorId ?? null,
      proveedorNombre: compra.proveedorNombre ?? null,
      proveedorRuc: compra.proveedorRuc ?? null,
      fecha: compra.fecha ?? null,
      numeroDocumento: compra.numeroDocumento ?? null,
      facturaImagenPathname: compra.facturaImagenPathname ?? null,
      facturaImagenNombre: compra.facturaImagenNombre ?? null,
      estado: compra.estado ?? null,
      correctedAt: new Date().toISOString(),
      correctedBy: decoded.uid,
    };

    await compraRef.update({
      originalDocument: compra.originalDocument ?? originalSnapshot,
      documentCorrectionHistory: FieldValue.arrayUnion(originalSnapshot),
      documentCorrectionReason: reason || null,
      documentCorrectionType: isConsumerFinal(compra.proveedorRuc) || isConsumerFinal(compra.proveedorNombre)
        ? 'CONSUMIDOR_FINAL_REEMPLAZADO'
        : 'DOCUMENTO_REEMPLAZADO',
      documentCorrectedAt: FieldValue.serverTimestamp(),
      documentCorrectedBy: decoded.uid,
      documentStatus: 'Corregido',
      estado: status.includes('pendiente') ? 'Pendiente' : compra.estado || 'Corregida',
      proveedorNombre,
      proveedorRuc,
      fecha,
      numeroDocumento,
      usedForTax: true,
      excludeFrom104: false,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: decoded.uid,
    });

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'CORREGIR',
      module: 'Compras',
      description: `Corrigió documento de compra ${compra.numeroDocumento || compraId} por ${numeroDocumento}.`,
    });

    return NextResponse.json({
      success: true,
      compra: {
        id: compraId,
        proveedorNombre,
        proveedorRuc,
        fecha,
        numeroDocumento,
        documentStatus: 'Corregido',
      },
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo corregir el documento de compra.') },
      { status: 500 }
    );
  }
}
