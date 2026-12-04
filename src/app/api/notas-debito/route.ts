import { hoyEcuador } from '@/lib/fecha-ecuador';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';

const readString = (value: unknown) => String(value ?? '').trim();
const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
const money = (value: unknown) => Math.round(numberValue(value) * 100) / 100;

const validReasons = new Set(['intereses', 'costos_gastos', 'diferencia_precio', 'recargo']);

async function authorize(request: NextRequest, companyId: string) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('No autorizado.');
  }

  const token = authHeader.split('Bearer ')[1];
  const decoded = await adminAuth.verifyIdToken(token);
  await requireCompanyRole(
    companyId,
    decoded.uid,
    ['owner', 'admin', 'accountant', 'contador'],
    'Tu rol no permite gestionar notas de débito.'
  );
  await requireCompanyPlan(companyId, 'basic', 'Notas de Débito', 'gestionar notas de débito');
  return decoded;
}

export async function GET(request: NextRequest) {
  try {
    const companyId = readString(request.nextUrl.searchParams.get('companyId'));
    if (!companyId) {
      return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    }

    await authorize(request, companyId);
    const snapshot = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('notasDebito')
      .orderBy('createdAt', 'desc')
      .get();

    return NextResponse.json({
      notas: snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        ...docSnap.data(),
      })),
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudieron cargar las notas de débito.') },
      { status: error.message === 'No autorizado.' ? 401 : 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const companyId = readString(body.companyId);
    const reasonCode = readString(body.reasonCode);
    const relatedDocument = readString(body.relatedDocument).slice(0, 18);
    const thirdPartyName = readString(body.thirdPartyName);
    const thirdPartyRuc = readString(body.thirdPartyRuc);
    const description = readString(body.description);
    const issueDate = readString(body.issueDate);
    const base = money(body.base);
    const ivaRate = numberValue(body.ivaRate);
    const iva = money(base * (ivaRate / 100));
    const total = money(base + iva);

    if (!companyId) {
      return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    }

    const decoded = await authorize(request, companyId);

    if (!validReasons.has(reasonCode)) {
      return NextResponse.json(
        { error: 'La nota de débito solo aplica para intereses, costos/gastos, diferencia de precio o recargos.' },
        { status: 400 }
      );
    }

    if (!relatedDocument || !thirdPartyName || !thirdPartyRuc || !issueDate || !description || base <= 0) {
      return NextResponse.json(
        { error: 'Documento relacionado, tercero, fecha, descripción y base mayor a cero son obligatorios.' },
        { status: 400 }
      );
    }

    if (!/^\d{13}$/.test(thirdPartyRuc)) {
      return NextResponse.json({ error: 'El RUC debe tener 13 dígitos.' }, { status: 400 });
    }

    const ref = adminDb.collection('companies').doc(companyId).collection('notasDebito').doc();
    await ref.set({
      companyId,
      numero: `ND-${hoyEcuador().slice(0, 4)}-${ref.id.slice(0, 6).toUpperCase()}`,
      relatedDocument,
      thirdPartyName,
      thirdPartyRuc,
      issueDate,
      reasonCode,
      description,
      base,
      ivaRate,
      iva,
      total,
      estado: 'Borrador',
      sriStatus: 'No emitida',
      createdAt: FieldValue.serverTimestamp(),
      createdBy: decoded.uid,
      updatedAt: FieldValue.serverTimestamp(),
    });

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: 'CREAR',
      module: 'Notas de Débito',
      description: `Creó nota de débito ${relatedDocument} por ${total.toFixed(2)}.`,
    });

    return NextResponse.json({ success: true, notaId: ref.id, total });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo crear la nota de débito.') },
      { status: error.message === 'No autorizado.' ? 401 : 500 }
    );
  }
}
