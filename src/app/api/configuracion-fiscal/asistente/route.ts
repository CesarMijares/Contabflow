/**
 * Asistente tributario (prototipo p66): lee y guarda el perfil tributario sugerido.
 *
 * GET  ?companyId= → datos para prellenar (RUC y razón social ya guardados, perfil anterior).
 * POST { companyId, respuestas, confirmado: true } → el servidor recalcula la sugerencia con
 *      src/lib/perfil-tributario.ts (no confía en lo que calcule el navegador) y guarda:
 *      - config/obligaciones: RIMPE, Negocio Popular, contabilidad, contribuyente especial y agente
 *        de retención (lo que ya usan la emisión y el calendario tributario);
 *      - config/perfil_firma: RUC y razón social solo si aún no hay RUC guardado;
 *      - config/perfil_tributario: las respuestas, el régimen sugerido y las demás calificaciones.
 * Se permite desde el plan de prueba: es parte de crear la empresa.
 */
import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, HttpError, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { resolverPerfil, type RespuestasAsistente } from '@/lib/perfil-tributario';

const ROLES = ['owner', 'admin', 'accountant', 'contador'] as const;
const clean = (v: unknown) => String(v ?? '').trim();

async function autorizar(request: NextRequest, companyId: string, action: string) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw new HttpError('No autorizado.', 401, 'UNAUTHORIZED');
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  if (!companyId) throw new HttpError('Falta la empresa.', 400, 'BAD_REQUEST');
  await requireCompanyRole(companyId, decoded.uid, [...ROLES], 'Tu rol no permite modificar la configuración tributaria.');
  await requireCompanyPlan(companyId, 'trial', 'Configuración tributaria', action);
  return decoded.uid;
}

export async function GET(request: NextRequest) {
  try {
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    await autorizar(request, companyId, 'consultar la configuración tributaria');
    const ref = adminDb.collection('companies').doc(companyId);
    const [company, firma, perfil] = await Promise.all([
      ref.get(),
      ref.collection('config').doc('perfil_firma').get(),
      ref.collection('config').doc('perfil_tributario').get(),
    ]);
    const f = firma.data() ?? {};
    return NextResponse.json({
      // RUC guardado en Configuración fiscal o, si aún no hay, el que se dio al crear la empresa.
      ruc: clean(f.ruc) || clean(company.data()?.ruc).replace(/\D/g, ''),
      razonSocial: clean(f.razon_social) || clean(company.data()?.legalName) || clean(company.data()?.name),
      rucBloqueado: Boolean(clean(f.ruc)),
      perfil: perfil.exists ? perfil.data() : null,
    });
  } catch (error) {
    return accessDeniedResponse(error) ?? NextResponse.json({ error: safeErrorMessage(error, 'No se pudo cargar.') }, { status: (error as any)?.status ?? 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const uid = await autorizar(request, companyId, 'guardar la configuración tributaria');
    if (body.confirmado !== true) {
      throw new HttpError('Confirma que revisaste tu RUC en el SRI antes de guardar.', 400, 'CONFIRMATION_REQUIRED');
    }
    let perfil: ReturnType<typeof resolverPerfil>;
    try {
      perfil = resolverPerfil((body.respuestas ?? {}) as RespuestasAsistente);
    } catch (error) {
      throw new HttpError((error as Error).message, 400, 'INVALID_ANSWERS');
    }

    const ref = adminDb.collection('companies').doc(companyId);
    const firmaRef = ref.collection('config').doc('perfil_firma');
    const firma = (await firmaRef.get()).data() ?? {};
    const rucGuardado = clean(firma.ruc);
    if (rucGuardado && rucGuardado !== perfil.ruc) {
      throw new HttpError(
        `El RUC ${perfil.ruc} no coincide con el de Configuración fiscal (${rucGuardado}). Cámbialo allí si de verdad es otro.`,
        409,
        'RUC_MISMATCH'
      );
    }

    const ts = new Date().toISOString();
    const batch = adminDb.batch();
    batch.set(ref.collection('config').doc('obligaciones'), { ...perfil.obligaciones, updated_at: ts }, { merge: true });
    if (!rucGuardado) batch.set(firmaRef, { ruc: perfil.ruc, razon_social: perfil.razonSocial, updated_at: ts }, { merge: true });
    batch.set(ref.collection('config').doc('perfil_tributario'), {
      categoria: perfil.categoria,
      forma: perfil.forma,
      rangoIngresos: perfil.rangoIngresos,
      actividad: perfil.actividad,
      regimenSugerido: perfil.regimen.id,
      obligadoContabilidadSugerido: perfil.contabilidad.obligado,
      calificaciones: perfil.calificaciones,
      resoluciones: perfil.resoluciones,
      confirmadoAt: ts,
      confirmadoPor: uid,
      version: 1,
    });
    await batch.commit();

    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'CONFIGURAR',
      module: 'Configuracion Fiscal',
      description: `Asistente tributario: ${perfil.regimen.texto}; contabilidad ${perfil.contabilidad.texto}.`,
    });

    return NextResponse.json({ ok: true, regimen: perfil.regimen, contabilidad: perfil.contabilidad, leyendas: perfil.leyendas });
  } catch (error) {
    return accessDeniedResponse(error) ?? NextResponse.json({ error: safeErrorMessage(error, 'No se pudo guardar.'), code: (error as any)?.code }, { status: (error as any)?.status ?? 500 });
  }
}
