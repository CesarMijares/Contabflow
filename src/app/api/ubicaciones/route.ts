import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { accessDeniedResponse, HttpError, safeErrorMessage } from '@/lib/http-error';
import { requireActiveSession } from '@/lib/session-guard';
import { clientesHuerfanos, sanitizarCatalogo, type Ubicacion } from '@/lib/ubicaciones';
import { leerCatalogo, loadUbicaciones, ubicacionesRef } from '@/lib/ubicaciones-admin';

/** Asociaciones, pasillos y bloques donde están los clientes (O-30). */

const clean = (v: unknown) => String(v ?? '').trim();

async function authorize(request: NextRequest, companyId: string, action: string) {
  if (!companyId) throw new HttpError('Empresa obligatoria.', 400);
  const header = request.headers.get('authorization');
  if (!header?.startsWith('Bearer ')) throw Object.assign(new Error('No autorizado.'), { status: 401 });
  const decoded = await adminAuth.verifyIdToken(header.slice(7));
  await requireActiveSession(request, decoded.uid);
  await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], `Tu rol no permite ${action}.`);
  await requireCompanyPlan(companyId, 'basic', 'Clientes', action);
  return decoded.uid;
}

function failure(error: any, fallback: string) {
  const accessDenied = accessDeniedResponse(error);
  if (accessDenied) return accessDenied;
  if (error?.status === 401) return NextResponse.json({ error: error.message }, { status: 401 });
  if (error instanceof HttpError && error.status < 500) return NextResponse.json({ error: error.message }, { status: error.status });
  return NextResponse.json({ error: safeErrorMessage(error, fallback) }, { status: 500 });
}

export async function GET(request: NextRequest) {
  try {
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    await authorize(request, companyId, 'ver las ubicaciones');
    return NextResponse.json(await loadUbicaciones(companyId));
  } catch (error: any) {
    return failure(error, 'No se pudieron cargar las ubicaciones.');
  }
}

/** Guarda el catálogo completo: el orden de la lista es el del recorrido. */
export async function PUT(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const uid = await authorize(request, companyId, 'cambiar las ubicaciones');
    const parsed = sanitizarCatalogo(body.asociaciones);
    if ('error' in parsed) throw new HttpError(parsed.error, 400);
    const { asociaciones } = parsed;

    const ref = ubicacionesRef(companyId);
    const conUbicacion = adminDb.collection('companies').doc(companyId).collection('clientes');
    const version = await adminDb.runTransaction(async (tx) => {
      const [snap, clientes] = await Promise.all([tx.get(ref), tx.get(conUbicacion)]);
      const actual = leerCatalogo(snap);
      if (Number(body.version ?? 0) !== actual.version) throw new HttpError('Otra persona cambió las ubicaciones. Vuelve a cargar la página.', 409);
      const motivo = clientesHuerfanos(asociaciones, actual.asociaciones, clientes.docs.map((d) => d.data().ubicacion as Ubicacion | null));
      if (motivo) throw new HttpError(motivo, 409);
      tx.set(ref, { asociaciones, version: actual.version + 1, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid });
      return actual.version + 1;
    });
    await createAuditRecordAdmin({ companyId, uid, action: 'EDITAR', module: 'Clientes', description: `Actualizó las ubicaciones: ${asociaciones.length} asociaciones y ${asociaciones.reduce((n, a) => n + a.pasillos.length, 0)} pasillos.` });
    return NextResponse.json({ success: true, asociaciones, version });
  } catch (error: any) {
    return failure(error, 'No se pudieron guardar las ubicaciones.');
  }
}
