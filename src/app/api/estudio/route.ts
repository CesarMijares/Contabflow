import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import { getRemainingPlanDays } from '@/lib/billing';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { buildAgenda, buildRow, previousPeriod, type CompanySignals } from '@/lib/portfolio';

/**
 * Vista para estudios contables (ítem 52). GET: estado de todas las empresas donde el usuario
 * es dueño, administrador o contador (tope de 100), con consultas acotadas (conteos y limit).
 * No da acceso nuevo: solo resume empresas a las que el usuario ya pertenece.
 */

const clean = (v: unknown) => String(v ?? '').trim();
const ROLES = ['owner', 'admin', 'accountant', 'contador'];
const MAX_EMPRESAS = 100;
const SIN_AUTORIZAR_EXCLUIDOS = ['AUTORIZADO', 'No enviado', 'No aplica', 'Apertura', 'ANULADA'];

async function pool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>) {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]);
      }
    })
  );
  return out;
}

async function signalsFor(companyId: string, rol: string, hoy: string): Promise<CompanySignals | null> {
  const ref = adminDb.collection('companies').doc(companyId);
  const [companySnap, firmaSnap, obligacionesSnap] = await Promise.all([
    ref.get(),
    ref.collection('config').doc('perfil_firma').get(),
    ref.collection('config').doc('obligaciones').get(),
  ]);
  if (!companySnap.exists) return null;
  const c = companySnap.data() ?? {};
  const firma = firmaSnap.data() ?? {};
  // El régimen se guarda en config/obligaciones (H-18).
  const regimen = obligacionesSnap.data() ?? {};
  const perfil = {
    ruc: clean(c.ruc || firma.ruc),
    contribuyente_rimpe: Boolean(regimen.contribuyente_rimpe),
    negocio_popular: Boolean(regimen.negocio_popular),
    agente_retencion: Boolean(regimen.agente_retencion),
    obligado_contabilidad: Boolean(regimen.obligado_contabilidad),
  };
  const nombre = clean(c.companyName || c.legalName || c.name) || perfil.ruc || companyId;
  const planDias = c.planExpiresAt ? getRemainingPlanDays(c.planExpiresAt) : null;
  const activa = String(c.status || 'active').toLowerCase() === 'active';
  const base = { id: companyId, nombre, rol, perfil, plan: clean(c.plan) || 'trial', planDias: activa ? planDias : -1 };
  if (!activa || (planDias !== null && planDias < 0)) return { ...base, datos: null };

  const periodo = previousPeriod(hoy);
  const [iva, decl, rolSnap, empleados, facturas, retenciones, recibidos] = await Promise.all([
    ref.collection('journal_entries').where('reference.operationId', '==', `IVA-${periodo}-LIQ`).limit(1).get(),
    ref.collection('declaraciones_103').doc(periodo).get(),
    ref.collection('roles_pago').doc(periodo).get(),
    ref.collection('empleados').limit(1).get(),
    ref.collection('facturas').where('estadoSRI', 'not-in', SIN_AUTORIZAR_EXCLUIDOS).count().get(),
    ref.collection('retenciones').where('estadoSRI', 'in', ['DEVUELTA', 'NO AUTORIZADO', 'RECHAZADA']).count().get(),
    ref.collection('comprobantes_recibidos').where('estado', '==', 'nuevo').count().get(),
  ]);
  const d = decl.data();
  const f103 = d?.estado === 'declarado' ? (d?.pago?.entryId && !d?.pago?.anulado ? 'pagado' : 'declarado') : d ? 'por_declarar' : null;
  return {
    ...base,
    datos: {
      periodo,
      ivaGenerado: !iva.empty,
      f103,
      empleados: empleados.size,
      rolMes: rolSnap.exists ? (rolSnap.data()?.status === 'aprobado' ? 'aprobado' : 'borrador') : null,
      facturasSinAutorizar: facturas.data().count,
      retencionesRechazadas: retenciones.data().count,
      recibidosPorImportar: recibidos.data().count,
      firmaVence: firma.certificado_verificado_at ? clean(firma.fecha_vigencia).slice(0, 10) || null : null,
    },
  };
}

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    await requireActiveSession(request, decoded.uid);

    const profile = (await adminDb.collection('users').doc(decoded.uid).get()).data() ?? {};
    const ids = [...new Set((Array.isArray(profile.companyIds) ? profile.companyIds : []).map(clean).filter(Boolean))] as string[];
    // Solo empresas donde la persona es miembro con un rol que puede ver la contabilidad.
    const membresias = (
      await pool(ids, 10, async (id) => {
        const m = await adminDb.collection('companies').doc(id).collection('users').doc(decoded.uid).get();
        const rol = String(m.data()?.role ?? '').toLowerCase();
        return m.exists && ROLES.includes(rol) ? { id, rol } : null;
      })
    ).filter((x): x is { id: string; rol: string } => !!x);
    const recortadas = membresias.length > MAX_EMPRESAS;
    const hoy = hoyEcuador(new Date());
    const signals = (await pool(membresias.slice(0, MAX_EMPRESAS), 8, (m) => signalsFor(m.id, m.rol, hoy))).filter((s): s is CompanySignals => !!s);

    const filas = signals.map((s) => buildRow(s, hoy)).sort((a, b) => (a.proximo?.vence ?? '9999').localeCompare(b.proximo?.vence ?? '9999') || b.alertas - a.alertas);
    const agenda = buildAgenda(
      signals.filter((s) => s.datos).map((s) => ({ id: s.id, nombre: s.nombre, perfil: s.perfil })),
      hoy
    );
    return NextResponse.json({ hoy, empresas: filas, agenda, total: membresias.length, recortadas, maximo: MAX_EMPRESAS });
  } catch (error: any) {
    const denied = accessDeniedResponse(error);
    if (denied) return denied;
    return NextResponse.json({ error: safeErrorMessage(error, 'No se pudo cargar la cartera.') }, { status: 500 });
  }
}
