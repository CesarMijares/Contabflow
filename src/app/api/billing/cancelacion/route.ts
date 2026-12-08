import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyRole } from '@/lib/api-access';
import { requireActiveSession } from '@/lib/session-guard';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { BILLING_PLANS, isPlanExpired, normalizeBillingPlan, parsePlanExpiration } from '@/lib/billing';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { EXPORT_WINDOW_DAYS } from '@/lib/plan-expiry-reminders';

export const dynamic = 'force-dynamic';

/**
 * Mi suscripción: estado del plan y cancelación.
 *
 * Los planes son prepagados por 30 días y no se cobran solos, así que cancelar no
 * corta el acceso: la suscripción sigue hasta la fecha de vencimiento y no se
 * vuelve a pedir renovar. Desde esa fecha el dueño tiene EXPORT_WINDOW_DAYS días
 * para descargar sus datos (Acuerdo de encargo, punto 11). Solo el dueño puede
 * cancelar o reactivar. Abierto con el plan vencido (/mi-suscripcion es una ruta
 * de renovación).
 */

async function requireOwnerContext(request: NextRequest, companyId: string, roles: ('owner' | 'admin')[]) {
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    throw Object.assign(new Error('No autorizado.'), { status: 401 });
  }
  const decoded = await adminAuth.verifyIdToken(authHeader.slice(7));
  await requireActiveSession(request, decoded.uid);
  if (!companyId) throw Object.assign(new Error('Empresa obligatoria.'), { status: 400 });
  await requireCompanyRole(
    companyId,
    decoded.uid,
    roles,
    roles.length === 1 ? 'Solo el dueño de la empresa puede cancelar o reactivar la suscripción.' : 'Tu rol no permite ver la suscripción.'
  );
  const companyRef = adminDb.collection('companies').doc(companyId);
  const companySnap = await companyRef.get();
  if (!companySnap.exists) throw Object.assign(new Error('Empresa no encontrada.'), { status: 404 });
  return { decoded, companyRef, company: companySnap.data() || {} };
}

function exportDeadline(expiresAt: Date | null) {
  if (!expiresAt) return null;
  const date = new Date(`${hoyEcuador(expiresAt)}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + EXPORT_WINDOW_DAYS);
  return date.toISOString().slice(0, 10);
}

function serialize(company: Record<string, any>) {
  const expiresAt = parsePlanExpiration(company.planExpiresAt);
  const plan = normalizeBillingPlan(company.plan);
  const cancelacion = company.cancelacion?.estado === 'solicitada' ? company.cancelacion : null;
  return {
    plan,
    planName: BILLING_PLANS[plan]?.name || plan,
    planExpiresAt: expiresAt ? expiresAt.toISOString() : null,
    planVencido: isPlanExpired(company.planExpiresAt),
    cancelada: Boolean(cancelacion),
    cancelacionSolicitadaAt: cancelacion?.solicitadaAt?.toDate?.()?.toISOString?.() ?? null,
    exportarHasta: exportDeadline(expiresAt),
  };
}

async function audit(companyRef: FirebaseFirestore.DocumentReference, uid: string, email: string, action: string, description: string) {
  await companyRef.collection('auditoria').add({
    userId: uid,
    userName: email,
    userEmail: email,
    userAvatar: '',
    action,
    module: 'Suscripcion',
    description,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
}

function errorResponse(error: any, fallback: string) {
  const denied = accessDeniedResponse(error);
  if (denied) return denied;
  return NextResponse.json({ error: safeErrorMessage(error, fallback) }, { status: error?.status || 500 });
}

export async function GET(request: NextRequest) {
  try {
    const companyId = String(request.nextUrl.searchParams.get('companyId') || '').trim();
    const { company } = await requireOwnerContext(request, companyId, ['owner', 'admin']);
    return NextResponse.json(serialize(company));
  } catch (error) {
    return errorResponse(error, 'No se pudo leer la suscripción.');
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = String(body.companyId || '').trim();
    const motivo = String(body.motivo || '').trim().slice(0, 500);
    const { decoded, companyRef, company } = await requireOwnerContext(request, companyId, ['owner']);
    if (company.cancelacion?.estado === 'solicitada') return NextResponse.json(serialize(company));

    const cancelacion = {
      estado: 'solicitada',
      solicitadaAt: FieldValue.serverTimestamp(),
      solicitadaPor: decoded.uid,
      motivo: motivo || null,
    };
    await companyRef.set({ cancelacion }, { merge: true });
    await adminDb.collection('billing_cancellations').doc(companyId).set(
      {
        companyId,
        companyName: String(company.name || ''),
        ownerUid: decoded.uid,
        planExpiresAt: company.planExpiresAt || null,
        motivo: motivo || null,
        estado: 'solicitada',
        solicitadaAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    const vence = parsePlanExpiration(company.planExpiresAt);
    await audit(
      companyRef,
      decoded.uid,
      String(decoded.email || ''),
      'CANCELAR',
      `Se pidió cancelar la suscripción${vence ? `; el servicio sigue hasta el ${hoyEcuador(vence)}` : ''}.`
    );
    const fresh = (await companyRef.get()).data() || {};
    return NextResponse.json(serialize(fresh));
  } catch (error) {
    return errorResponse(error, 'No se pudo cancelar la suscripción.');
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const companyId = String(request.nextUrl.searchParams.get('companyId') || '').trim();
    const { decoded, companyRef } = await requireOwnerContext(request, companyId, ['owner']);
    await companyRef.set({ cancelacion: FieldValue.delete() }, { merge: true });
    await adminDb.collection('billing_cancellations').doc(companyId).set(
      { estado: 'revertida', revertidaAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
    await audit(companyRef, decoded.uid, String(decoded.email || ''), 'REACTIVAR', 'Se anuló la cancelación de la suscripción.');
    const fresh = (await companyRef.get()).data() || {};
    return NextResponse.json(serialize(fresh));
  } catch (error) {
    return errorResponse(error, 'No se pudo reactivar la suscripción.');
  }
}
