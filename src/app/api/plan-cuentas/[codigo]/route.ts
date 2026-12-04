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
  const membershipRef = adminDb
    .collection('companies')
    .doc(companyId)
    .collection('users')
    .doc(uid);
  const membershipSnap = await membershipRef.get();
  return membershipSnap.exists;
}

async function requireAuthenticatedUser(request: NextRequest) {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return null;
  }

  const token = authHeader.split('Bearer ')[1];
  const decodedToken = await adminAuth.verifyIdToken(token);
  await requireActiveSession(request, decodedToken.uid);
  return decodedToken.uid;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ codigo: string }> }
) {
  try {
    const uid = await requireAuthenticatedUser(request);
    if (!uid) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const companyId = searchParams.get('companyId');
    const { codigo } = await params;

    if (!companyId) {
      return NextResponse.json({ error: 'companyId es requerido' }, { status: 400 });
    }

    const hasMembership = await requireMembership(companyId, uid);
    if (!hasMembership) {
      return NextResponse.json({ error: 'No tienes acceso a esta empresa' }, { status: 403 });
    }

    const accountRef = adminDb
      .collection('companies')
      .doc(companyId)
      .collection('chart_of_accounts')
      .doc(codigo);

    const accountSnap = await accountRef.get();

    if (!accountSnap.exists) {
      return NextResponse.json({ error: 'Cuenta no encontrada' }, { status: 404 });
    }

    const accountData = accountSnap.data() ?? {};

    return NextResponse.json(
      {
        cuenta: {
          id: accountSnap.id,
          ...accountData,
          createdAt: accountData.createdAt?.toDate?.()?.toISOString() || null,
          updatedAt: accountData.updatedAt?.toDate?.()?.toISOString() || null,
        },
      },
      { status: 200 }
    );
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    console.error('Error en GET plan-cuentas/[codigo]:', error);
    return NextResponse.json(
      { error: safeErrorMessage(error, 'Error interno del servidor') },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ codigo: string }> }
) {
  try {
    const uid = await requireAuthenticatedUser(request);
    if (!uid) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const { codigo } = await params;
    const body = await request.json();
    const {
      nombre,
      tipoCuenta,
      naturalezaCuenta,
      grupoEstadoFinanciero,
      cuentaPadre,
      descripcion,
      companyId,
      isActive,
      aceptaMovimientos,
    } = body;

    if (!companyId || !nombre || !tipoCuenta || !naturalezaCuenta) {
      return NextResponse.json({ error: 'Faltan campos requeridos' }, { status: 400 });
    }

    const hasMembership = await requireMembership(companyId, uid);
    if (!hasMembership) {
      return NextResponse.json({ error: 'No tienes acceso a esta empresa' }, { status: 403 });
    }

    const type = normalizeAccountType(tipoCuenta);
    if (!type) {
      return NextResponse.json({ error: 'Tipo de cuenta inválido' }, { status: 400 });
    }

    const nature = normalizeAccountNature(naturalezaCuenta, type);
    if (!nature) {
      return NextResponse.json({ error: 'Naturaleza de cuenta inválida' }, { status: 400 });
    }

    const financialGroup = normalizeFinancialGroup(grupoEstadoFinanciero, type);
    if (!financialGroup) {
      return NextResponse.json({ error: 'Clasificación financiera inválida' }, { status: 400 });
    }

    const normalizedParentId =
      typeof cuentaPadre === 'string' && cuentaPadre.trim().length > 0
        ? cuentaPadre.trim()
        : null;

    if (normalizedParentId === codigo) {
      return NextResponse.json(
        { error: 'Una cuenta no puede ser su propia cuenta padre' },
        { status: 400 }
      );
    }

    if (normalizedParentId) {
      const parentSnap = await adminDb
        .collection('companies')
        .doc(companyId)
        .collection('chart_of_accounts')
        .doc(normalizedParentId)
        .get();

      if (!parentSnap.exists) {
        return NextResponse.json(
          { error: 'La cuenta padre seleccionada no existe' },
          { status: 400 }
        );
      }
    }

    const accountRef = adminDb
      .collection('companies')
      .doc(companyId)
      .collection('chart_of_accounts')
      .doc(codigo);

    const existingSnap = await accountRef.get();
    if (!existingSnap.exists) {
      return NextResponse.json({ error: 'Cuenta no encontrada' }, { status: 404 });
    }

    await accountRef.update({
      name: String(nombre).trim(),
      type,
      nature,
      financialGroup,
      parentId: normalizedParentId,
      description: typeof descripcion === 'string' ? descripcion.trim() || null : null,
      isActive: Boolean(isActive),
      acceptsEntries: Boolean(aceptaMovimientos),
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: uid,
    });

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'EDITAR',
      module: 'Plan de Cuentas',
      description: `Actualizó la cuenta contable ${codigo} - ${String(nombre).trim()}.`,
    });

    return NextResponse.json(
      {
        success: true,
        message: `Cuenta ${codigo} actualizada correctamente`,
      },
      { status: 200 }
    );
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    console.error('Error en PATCH plan-cuentas/[codigo]:', error);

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

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ codigo: string }> }
) {
  try {
    const uid = await requireAuthenticatedUser(request);
    if (!uid) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const companyId = searchParams.get('companyId');
    const { codigo } = await params;

    if (!companyId) {
      return NextResponse.json({ error: 'companyId es requerido' }, { status: 400 });
    }

    const hasMembership = await requireMembership(companyId, uid);
    if (!hasMembership) {
      return NextResponse.json({ error: 'No tienes acceso a esta empresa' }, { status: 403 });
    }

    const accountRef = adminDb
      .collection('companies')
      .doc(companyId)
      .collection('chart_of_accounts')
      .doc(codigo);

    const accountSnap = await accountRef.get();
    if (!accountSnap.exists) {
      return NextResponse.json({ error: 'Cuenta no encontrada' }, { status: 404 });
    }

    const childrenSnap = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('chart_of_accounts')
      .where('parentId', '==', codigo)
      .limit(1)
      .get();

    if (!childrenSnap.empty) {
      return NextResponse.json(
        { error: 'No se puede eliminar una cuenta que tiene cuentas hijas.' },
        { status: 409 }
      );
    }

    const journalLineSnap = await adminDb
      .collection('companies')
      .doc(companyId)
      .collection('journal_lines')
      .where('accountId', '==', codigo)
      .limit(1)
      .get();

    if (!journalLineSnap.empty) {
      return NextResponse.json(
        { error: 'No se puede eliminar una cuenta con movimientos contables registrados.' },
        { status: 409 }
      );
    }

    await accountRef.delete();

    const accountData = accountSnap.data() ?? {};
    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'ELIMINAR',
      module: 'Plan de Cuentas',
      description: `Eliminó la cuenta contable ${codigo} - ${accountData.name ?? ''}.`,
    });

    return NextResponse.json({ success: true, message: 'Cuenta eliminada correctamente.' });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    console.error('Error en DELETE plan-cuentas/[codigo]:', error);
    return NextResponse.json(
      { error: safeErrorMessage(error, 'Error interno del servidor') },
      { status: 500 }
    );
  }
}
