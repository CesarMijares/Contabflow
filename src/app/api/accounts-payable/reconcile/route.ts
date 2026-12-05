import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { purchaseBalanceCents } from '@/lib/withholding';

const clean = (value: unknown) => String(value ?? '').trim();

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const toCents = (value: unknown) => Math.round(numberValue(value) * 100);
const fromCents = (value: number) => value / 100;

const normalize = (value: unknown) =>
  clean(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    await requireActiveSession(request, decoded.uid);

    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);

    if (!companyId) {
      return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite sincronizar cuentas por pagar.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Cuentas por Pagar', 'sincronizar saldos');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const purchasesSnap = await companyRef.collection('compras').get();
    const updates: Array<{
      id: string;
      numeroDocumento: string | null;
      proveedorNombre: string;
      previousBalance: number;
      nextBalance: number;
      reason: string;
    }> = [];

    purchasesSnap.docs.forEach((docSnap) => {
      const purchase = docSnap.data();
      const estado = normalize(purchase.estado);
      if (estado.includes('anulad')) return;

      const storedBalanceCents =
        purchase.saldoPendiente == null ? null : Math.max(toCents(purchase.saldoPendiente), 0);
      // Total − pagos − retención autorizada.
      const computedBalanceCents = purchaseBalanceCents(purchase);
      const isCredit =
        normalize(purchase.formaPago).includes('credito') ||
        computedBalanceCents > 0 ||
        (storedBalanceCents ?? 0) > 0;

      if (!isCredit) return;

      const shouldCloseResidual = computedBalanceCents <= 1 && (storedBalanceCents ?? computedBalanceCents) <= 1;
      const storedDiffersFromComputed =
        storedBalanceCents !== null && storedBalanceCents !== computedBalanceCents;
      const shouldNormalizeZeroDocument = computedBalanceCents === 0 && normalize(purchase.estado) !== 'pagada';

      if (!shouldCloseResidual && !storedDiffersFromComputed && !shouldNormalizeZeroDocument) {
        return;
      }

      const nextBalanceCents = shouldCloseResidual ? 0 : computedBalanceCents;
      updates.push({
        id: docSnap.id,
        numeroDocumento: clean(purchase.numeroDocumento) || null,
        proveedorNombre: clean(purchase.proveedorNombre) || 'Proveedor',
        previousBalance: fromCents(storedBalanceCents ?? computedBalanceCents),
        nextBalance: fromCents(nextBalanceCents),
        reason: shouldCloseResidual
          ? 'Residuo de redondeo cerrado'
          : 'Saldo sincronizado contra total, pagos y retención',
      });
    });

    if (updates.length === 0) {
      return NextResponse.json({
        success: true,
        adjusted: 0,
        message: 'No se encontraron saldos por sincronizar.',
        updates: [],
      });
    }

    await adminDb.runTransaction(async (tx) => {
      updates.forEach((update) => {
        const purchaseRef = companyRef.collection('compras').doc(update.id);
        tx.update(purchaseRef, {
          saldoPendiente: update.nextBalance,
          estado: update.nextBalance <= 0 ? 'Pagada' : 'Pendiente',
          updatedAt: FieldValue.serverTimestamp(),
          reconciledAt: FieldValue.serverTimestamp(),
          reconciledBy: decoded.uid,
          reconciliationReason: update.reason,
        });
      });

      const auditRef = companyRef.collection('auditoria').doc();
      tx.set(auditRef, {
        userId: decoded.uid,
        userName: decoded.email || 'Usuario',
        userEmail: decoded.email || '',
        userAvatar: '',
        action: 'SINCRONIZAR',
        module: 'Cuentas por Pagar',
        description: `Sincronizo ${updates.length} saldo${updates.length === 1 ? '' : 's'} de CxP por redondeo o estado pagado.`,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json({
      success: true,
      adjusted: updates.length,
      message: `Se sincronizaron ${updates.length} documento${updates.length === 1 ? '' : 's'}.`,
      updates,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo sincronizar cuentas por pagar.') },
      { status: 500 }
    );
  }
}
