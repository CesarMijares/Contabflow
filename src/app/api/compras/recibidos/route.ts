import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { enforceRateLimit } from '@/lib/rate-limit';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { authorizeReceived, httpError, listInbox, processReceived, receivedFailure } from '@/lib/received-docs-admin';

/**
 * Comprobantes recibidos (ítem 45). GET: bandeja. POST: procesa claves de acceso (del reporte de
 * SRI en línea) y XML subidos; consulta al SRI las que no traen XML. PATCH: ignorar o restaurar.
 */

const clean = (v: unknown) => String(v ?? '').trim();
const MAX_CLAVES = 25;
const MAX_XMLS = 25;

export async function GET(request: NextRequest) {
  try {
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    await authorizeReceived(request, companyId, 'ver comprobantes recibidos');
    return NextResponse.json(await listInbox(companyId));
  } catch (error: any) {
    return receivedFailure(error, 'No se pudo cargar la bandeja.');
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    const uid = await authorizeReceived(request, companyId, 'descargar comprobantes recibidos');
    const claves: string[] = Array.isArray(body.claves) ? body.claves.map(clean).filter(Boolean) : [];
    const xmls: string[] = Array.isArray(body.xmls) ? body.xmls.map((x: unknown) => String(x ?? '')).filter(Boolean) : [];
    if (!claves.length && !xmls.length) throw httpError(400, 'No llegaron claves de acceso ni XML.');
    if (claves.length > MAX_CLAVES || xmls.length > MAX_XMLS) throw httpError(400, `Envía como máximo ${MAX_CLAVES} claves y ${MAX_XMLS} XML por vez.`);
    if (xmls.some((x) => x.length > 800_000)) throw httpError(400, 'Un XML es demasiado grande.');
    await enforceRateLimit('sriReceived', companyId);
    const result = await processReceived(companyId, uid, claves, xmls);
    await createAuditRecordAdmin({ companyId, uid, action: 'create', module: 'Compras', description: `Procesó ${result.results.length} comprobantes recibidos del SRI.` });
    return NextResponse.json(result);
  } catch (error: any) {
    return receivedFailure(error, 'No se pudieron procesar los comprobantes.');
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const clave = clean(body.claveAcceso);
    if (!companyId || !clave) return NextResponse.json({ error: 'Empresa y clave de acceso obligatorias.' }, { status: 400 });
    const uid = await authorizeReceived(request, companyId, 'editar comprobantes recibidos');
    const ref = adminDb.collection('companies').doc(companyId).collection('comprobantes_recibidos').doc(clave);
    const doc = (await ref.get()).data();
    if (!doc) throw httpError(404, 'Comprobante no encontrado.');
    if (['importado', 'importando'].includes(clean(doc.estado))) throw httpError(409, 'El comprobante ya se importó como compra.');
    const ignorar = body.ignorar === true;
    if (!ignorar && doc.estado !== 'ignorado') throw httpError(409, 'El comprobante no está ignorado.');
    await ref.set(
      ignorar
        ? { estado: 'ignorado', estadoPrevio: doc.estado, updatedAt: FieldValue.serverTimestamp(), updatedBy: uid }
        : { estado: clean(doc.estadoPrevio) || 'nuevo', estadoPrevio: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp(), updatedBy: uid },
      { merge: true }
    );
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return receivedFailure(error, 'No se pudo actualizar el comprobante.');
  }
}
