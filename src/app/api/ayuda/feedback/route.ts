import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { HELP_ARTICLES } from '@/lib/help-articles';

/** «¿Te sirvió?» de un artículo de ayuda (ítem 51). Solo guarda el artículo, el voto y la fecha. */
export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    await requireActiveSession(request, decoded.uid);
    const body = await request.json().catch(() => ({}));
    const articleId = String(body.articleId ?? '').trim();
    if (!HELP_ARTICLES.some((a) => a.id === articleId) || typeof body.util !== 'boolean') return NextResponse.json({ error: 'Datos no válidos.' }, { status: 400 });
    // Un voto por usuario y artículo: el último reemplaza al anterior.
    await adminDb.collection('help_feedback').doc(`${articleId}_${decoded.uid}`).set({ articleId, util: body.util, at: FieldValue.serverTimestamp() });
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: 'No se pudo guardar.' }, { status: 500 });
  }
}
