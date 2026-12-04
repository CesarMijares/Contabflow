import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

const clean = (value: unknown) => String(value ?? '').trim();

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const body = await request.json();
    const companyId = clean(body.companyId);
    const nextStatus = clean(body.status).toLowerCase();

    if (!companyId || !['active', 'inactive'].includes(nextStatus)) {
      return NextResponse.json({ error: 'Empresa y estado valido son obligatorios.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin'],
      'Tu rol no permite cambiar el estado de la empresa.'
    );

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [companySnap, userSnap] = await Promise.all([
      companyRef.get(),
      adminDb.collection('users').doc(decoded.uid).get(),
    ]);

    if (!companySnap.exists) {
      return NextResponse.json({ error: 'La empresa no existe.' }, { status: 404 });
    }

    const userData = userSnap.data() || {};
    const activeCompanyId = clean(userData.activeCompanyId);
    const isCurrentActiveCompany = activeCompanyId === companyId;
    let replacementCompanyId: string | null = null;
    let replacementRole: string | null = null;

    if (nextStatus === 'inactive' && isCurrentActiveCompany) {
      const companyIds = Array.isArray(userData.companyIds) ? userData.companyIds.map(clean).filter(Boolean) : [];
      for (const candidateId of companyIds) {
        if (candidateId === companyId) continue;
        const [candidateSnap, memberSnap] = await Promise.all([
          adminDb.collection('companies').doc(candidateId).get(),
          adminDb.collection('companies').doc(candidateId).collection('users').doc(decoded.uid).get(),
        ]);
        if (
          candidateSnap.exists &&
          memberSnap.exists &&
          String(candidateSnap.data()?.status || 'active').toLowerCase() !== 'inactive'
        ) {
          replacementCompanyId = candidateId;
          replacementRole = clean(memberSnap.data()?.role) || null;
          break;
        }
      }

      if (!replacementCompanyId) {
        return NextResponse.json(
          { error: 'Antes debes tener otra empresa activa disponible para seguir operando.' },
          { status: 409 }
        );
      }
    }

    const batch = adminDb.batch();
    batch.update(companyRef, {
      status: nextStatus,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: decoded.uid,
    });

    if (replacementCompanyId) {
      batch.set(
        adminDb.collection('users').doc(decoded.uid),
        {
          activeCompanyId: replacementCompanyId,
          role: replacementRole,
        },
        { merge: true }
      );
    }

    await batch.commit();

    await createAuditRecordAdmin({
      companyId,
      uid: decoded.uid,
      action: nextStatus === 'active' ? 'ACTIVATE_COMPANY' : 'DEACTIVATE_COMPANY',
      module: 'Empresas',
      description: `${nextStatus === 'active' ? 'Activo' : 'Inactivo'} la empresa ${clean(companySnap.data()?.name)}.`,
    });

    return NextResponse.json({ success: true, companyId, status: nextStatus, replacementCompanyId });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cambiar el estado de la empresa.') },
      { status: 500 }
    );
  }
}
