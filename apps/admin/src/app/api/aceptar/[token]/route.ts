import { NextResponse } from 'next/server';
import { validateAcceptance } from '@/lib/legal';
import { acceptByToken } from '@/lib/legal-data';
import { writeAudit, requestMeta } from '@/lib/audit';

/** Aceptación pública con token de un solo uso. Sin sesión; solo este documento. */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const v = validateAcceptance(body);
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
  try {
    const { doc } = await acceptByToken(token, v, requestMeta(request));
    await writeAudit({ request, action: 'legal_accept', result: 'success', email: v.email, reason: `Aceptación en línea de «${doc.title}» (${doc.companyName}) hash=${doc.hash.slice(0, 12)}`, target: doc.companyId }).catch(() => undefined);
    return NextResponse.json({ ok: true, summary: 'Gracias. Tu aceptación quedó registrada con fecha y hora del servidor.' });
  } catch (e: any) {
    await writeAudit({ request, action: 'legal_accept', result: 'error', email: v.email, reason: e?.message || 'Error de aceptación', target: null }).catch(() => undefined);
    return NextResponse.json({ error: e?.message || 'No se pudo registrar la aceptación.' }, { status: e?.status || 500 });
  }
}
