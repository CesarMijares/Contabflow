import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import {
  normalizeAccountNature,
  normalizeAccountType,
  normalizeFinancialGroup,
} from '@/lib/chart-of-accounts-import';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { requireActiveSession } from '@/lib/session-guard';

async function requireMembership(companyId: string, uid: string) {
  const membershipRef = adminDb.collection('companies').doc(companyId).collection('users').doc(uid);
  const membershipSnap = await membershipRef.get();
  return membershipSnap.exists;
}

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decodedToken = await adminAuth.verifyIdToken(token);
    await requireActiveSession(request, decodedToken.uid);
    const uid = decodedToken.uid;

    const body = await request.json();
    const {
      codigo,
      nombre,
      tipoCuenta,
      naturalezaCuenta,
      grupoEstadoFinanciero,
      cuentaPadre,
      nivelCuenta,
      descripcion,
      companyId,
    } = body;

    if (!codigo || !nombre || !tipoCuenta || !naturalezaCuenta || !companyId) {
      return NextResponse.json({ error: 'Faltan campos requeridos' }, { status: 400 });
    }

    const hasMembership = await requireMembership(companyId, uid);
    if (!hasMembership) {
      return NextResponse.json({ error: 'No tienes acceso a esta empresa' }, { status: 403 });
    }

    const code = String(codigo).trim();
    const name = String(nombre).trim();
    const type = normalizeAccountType(tipoCuenta);
    const nature = normalizeAccountNature(naturalezaCuenta, type ?? undefined);
    const financialGroup = normalizeFinancialGroup(grupoEstadoFinanciero, type ?? undefined);

    if (!type) {
      return NextResponse.json({ error: 'Tipo de cuenta inválido' }, { status: 400 });
    }

    if (!nature) {
      return NextResponse.json({ error: 'Naturaleza de cuenta inválida' }, { status: 400 });
    }

    if (!financialGroup) {
      return NextResponse.json({ error: 'Clasificación financiera inválida' }, { status: 400 });
    }

    const accountRef = adminDb
      .collection('companies')
      .doc(companyId)
      .collection('chart_of_accounts')
      .doc(code);

    const existingSnap = await accountRef.get();
    if (existingSnap.exists) {
      return NextResponse.json(
        { error: `El código ${code} ya existe en el plan de cuentas` },
        { status: 409 }
      );
    }

    const acceptsEntries = nivelCuenta === 'grupo' ? false : true;

    await accountRef.set({
      code,
      name,
      type,
      nature,
      financialGroup,
      parentId: cuentaPadre || null,
      isActive: true,
      acceptsEntries,
      description: descripcion?.trim() || null,
      balance: 0,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      createdBy: uid,
    });

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'CREAR',
      module: 'Plan de Cuentas',
      description: `Creó la cuenta contable ${code} - ${name}.`,
    });

    return NextResponse.json(
      {
        success: true,
        message: `Cuenta ${code} creada correctamente`,
        cuenta: {
          id: code,
          code,
          name,
          type,
          nature,
          financialGroup,
          parentId: cuentaPadre || null,
          isActive: true,
          acceptsEntries,
          description: descripcion?.trim() || null,
          balance: 0,
        },
      },
      { status: 201 }
    );
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    console.error('Error en API plan-cuentas:', error);

    if (error.code === 'auth/id-token-expired' || error.code === 'auth/invalid-id-token') {
      return NextResponse.json(
        { error: 'Sesión expirada. Por favor inicia sesión nuevamente.' },
        { status: 401 }
      );
    }

    return NextResponse.json(
      { error: safeErrorMessage(error, 'Error interno del servidor') },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decodedToken = await adminAuth.verifyIdToken(token);
    await requireActiveSession(request, decodedToken.uid);
    const uid = decodedToken.uid;

    const { searchParams } = new URL(request.url);
    const companyId = searchParams.get('companyId');

    if (!companyId) {
      return NextResponse.json({ error: 'companyId es requerido' }, { status: 400 });
    }

    const hasMembership = await requireMembership(companyId, uid);
    if (!hasMembership) {
      return NextResponse.json({ error: 'No tienes acceso a esta empresa' }, { status: 403 });
    }

    const snapshot = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('chart_of_accounts')
      .orderBy('code', 'asc')
      .get();

    const cuentas = snapshot.docs.map((snapshotDoc) => ({
      id: snapshotDoc.id,
      ...snapshotDoc.data(),
      createdAt: snapshotDoc.data().createdAt?.toDate?.()?.toISOString() || null,
      updatedAt: snapshotDoc.data().updatedAt?.toDate?.()?.toISOString() || null,
    }));

    return NextResponse.json({ cuentas }, { status: 200 });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    console.error('Error en GET plan-cuentas:', error);
    return NextResponse.json(
      { error: safeErrorMessage(error, 'Error interno del servidor') },
      { status: 500 }
    );
  }
}
