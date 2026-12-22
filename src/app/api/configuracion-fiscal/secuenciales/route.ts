import { NextRequest, NextResponse } from 'next/server';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { HttpError, accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { planearSecuenciales, secuencialesDe, type CambioSecuencial, type SecuencialAmbiente } from '@/lib/secuenciales';
import { normalizeAmbiente } from '@/lib/sri-environment';

const clean = (value: unknown) => String(value ?? '').trim();
const HISTORIAL_MAX = 50;

async function login(request: NextRequest) {
  const header = request.headers.get('authorization');
  if (!header?.startsWith('Bearer ')) throw new HttpError('No autorizado.', 401);
  return adminAuth.verifyIdToken(header.split('Bearer ')[1]);
}

function failure(error: any, fallback: string) {
  const accessDenied = accessDeniedResponse(error);
  if (accessDenied) return accessDenied;
  return NextResponse.json({ error: safeErrorMessage(error, fallback) }, { status: Number(error?.status) || 500 });
}

/** Numeración de los seis comprobantes en los dos ambientes (H-07). */
export async function GET(request: NextRequest) {
  try {
    const decoded = await login(request);
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    const { role } = await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite consultar la numeración.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Configuracion fiscal', 'consultar la numeración');
    const firma = (await adminDb.collection('companies').doc(companyId).collection('config').doc('perfil_firma').get()).data() ?? {};
    return NextResponse.json({
      ambiente: normalizeAmbiente(firma.ambiente),
      establecimiento: clean(firma.codigo_establecimiento) || '001',
      puntoEmision: clean(firma.punto_emision) || '001',
      puedeEditar: role === 'owner' || role === 'admin',
      secuenciales: { pruebas: secuencialesDe(firma, 'pruebas'), produccion: secuencialesDe(firma, 'produccion') },
      historial: Array.isArray(firma.secuenciales_historial) ? firma.secuenciales_historial.slice(0, HISTORIAL_MAX) : [],
    });
  } catch (error) {
    return failure(error, 'No se pudo cargar la numeración.');
  }
}

export async function POST(request: NextRequest) {
  try {
    const decoded = await login(request);
    const body = await request.json();
    const companyId = clean(body.companyId);
    const ambiente = clean(body.ambiente) as SecuencialAmbiente;
    const ultimos = body.ultimos && typeof body.ultimos === 'object' ? (body.ultimos as Record<string, unknown>) : null;
    if (!companyId || !ultimos || !['pruebas', 'produccion'].includes(ambiente)) {
      return NextResponse.json({ error: 'Empresa, ambiente y números son obligatorios.' }, { status: 400 });
    }
    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin'], 'Solo el dueño o un administrador puede cambiar la numeración.');
    await requireCompanyPlan(companyId, 'basic', 'Configuracion fiscal', 'cambiar la numeración');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const firmaRef = companyRef.collection('config').doc('perfil_firma');
    // En transacción: si alguien emite a la vez, el mínimo se revisa con el número ya consumido.
    const cambios = await adminDb.runTransaction(async (tx): Promise<CambioSecuencial[]> => {
      const firma = (await tx.get(firmaRef)).data() ?? {};
      const plan = planearSecuenciales(secuencialesDe(firma, ambiente), ultimos);
      if (plan.errores.length) throw new HttpError(plan.errores.join(' '), 400, 'SECUENCIAL_INVALIDO');
      if (!plan.cambios.length) return [];
      const at = new Date().toISOString();
      const anterior = Array.isArray(firma.secuenciales_historial) ? firma.secuenciales_historial : [];
      const nuevos = plan.cambios.map((c) => ({ at, por: decoded.email || decoded.uid, ambiente, comprobante: c.label, de: c.de, a: c.a }));
      const factura = plan.cambios.find((c) => c.key === 'factura');
      const activo = normalizeAmbiente(firma.ambiente) === ambiente;
      tx.set(
        firmaRef,
        {
          ...Object.fromEntries(plan.cambios.map((c) => [c.campo, { [ambiente]: c.a }])),
          ...(factura && activo ? { secuencial_actual: factura.a } : {}),
          secuenciales_historial: [...nuevos, ...anterior].slice(0, HISTORIAL_MAX),
          updated_at: at,
          updatedBy: decoded.uid,
        },
        { merge: true }
      );
      if (factura && activo) {
        tx.set(companyRef, { sriIssuer: { secuencial_actual: factura.a }, updatedAt: at }, { merge: true });
      }
      return plan.cambios;
    });

    if (cambios.length) {
      await createAuditRecordAdmin({
        companyId,
        uid: decoded.uid,
        action: 'CONFIGURAR',
        module: 'Configuracion Fiscal',
        description: `Cambio la numeración (${ambiente}): ${cambios.map((c) => `${c.label} ${c.de} → ${c.a}`).join('; ')}.`,
      });
    }
    return NextResponse.json({ success: true, cambios });
  } catch (error) {
    return failure(error, 'No se pudo guardar la numeración.');
  }
}
