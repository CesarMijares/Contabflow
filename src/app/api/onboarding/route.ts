import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { validateEcuadorRuc } from '@/lib/ecuador-ruc';
import { ambienteDeClave } from '@/lib/sri-environment';
import { evaluate, type OnboardingSignals } from '@/lib/onboarding';

/**
 * Guía de primeros pasos (ítem 51). GET: estado de cada paso, calculado con datos reales y con
 * consultas acotadas (limit). PUT {oculta}: oculta o muestra la guía para este usuario.
 */

const clean = (v: unknown) => String(v ?? '').trim();

async function auth(request: NextRequest, companyId: string) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw Object.assign(new Error('No autorizado.'), { status: 401 });
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  await requireActiveSession(request, decoded.uid);
  await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite ver la guía.');
  return decoded.uid;
}

function failure(error: any, fallback: string) {
  const denied = accessDeniedResponse(error);
  if (denied) return denied;
  if (error?.status === 401) return NextResponse.json({ error: error.message }, { status: 401 });
  return NextResponse.json({ error: safeErrorMessage(error, fallback) }, { status: 500 });
}

export async function GET(request: NextRequest) {
  try {
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    const uid = await auth(request, companyId);
    const ref = adminDb.collection('companies').doc(companyId);
    const [companySnap, firmaSnap, autorizadas, apertura, miembros, rol, recibida, userSnap] = await Promise.all([
      ref.get(),
      ref.collection('config').doc('perfil_firma').get(),
      ref.collection('facturas').where('estadoSRI', '==', 'AUTORIZADO').limit(50).get(),
      ref.collection('journal_entries').where('reference.module', '==', 'apertura').limit(5).get(),
      ref.collection('users').limit(30).get(),
      ref.collection('roles_pago').where('status', '==', 'aprobado').limit(1).get(),
      ref.collection('comprobantes_recibidos').where('estado', '==', 'importado').limit(1).get(),
      adminDb.collection('users').doc(uid).get(),
    ]);
    const company = companySnap.data() ?? {};
    const firma = firmaSnap.data() ?? {};
    const ambientes = autorizadas.docs.map((d) => ambienteDeClave(d.data().claveAcceso));
    const signals: OnboardingSignals = {
      rucValido: validateEcuadorRuc(clean(company.ruc || firma.ruc)).ok,
      datosEmisor: Boolean(clean(firma.direccion_matriz) && clean(firma.codigo_establecimiento) && clean(firma.punto_emision)),
      firmaCargada: Boolean(clean(firma.certificado_pathname) && firma.certificado_verificado_at),
      firmaVence: clean(firma.fecha_vigencia) || null,
      autorizadaPruebas: ambientes.some((a) => a === 'pruebas'),
      autorizadaProduccion: ambientes.some((a) => a === 'produccion'),
      ambienteProduccion: firma.ambiente === 'produccion',
      asientoApertura: apertura.docs.some((d) => clean(d.data().status) === 'POSTED'),
      miembroActivo: miembros.docs.some((d) => d.id !== uid && clean(d.data().role) !== 'owner' && ['active', 'verified'].includes(clean(d.data().status))),
      rolAprobado: !rol.empty,
      compraImportada: !recibida.empty,
    };
    const oculta = Boolean(userSnap.data()?.guiaPrimerosPasosOculta?.[companyId]);
    return NextResponse.json({ ...evaluate(signals), firmaVence: signals.firmaVence, oculta });
  } catch (error: any) {
    return failure(error, 'No se pudo calcular la guía.');
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    const uid = await auth(request, companyId);
    await adminDb
      .collection('users')
      .doc(uid)
      .set({ guiaPrimerosPasosOculta: { [companyId]: body.oculta === true ? true : FieldValue.delete() } }, { merge: true });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return failure(error, 'No se pudo guardar la preferencia.');
  }
}
