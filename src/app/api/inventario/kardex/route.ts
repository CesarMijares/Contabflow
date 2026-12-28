import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import {
  KardexError,
  activateKardex,
  findKardexAccounts,
  listAdjustments,
  listMovements,
  loadKardexConfig,
  loadValuation,
  previewActivation,
  registerAdjustment,
  kardexConfigRef,
  setInventoryAccount,
} from '@/lib/kardex-admin';

/**
 * Kardex de inventario (ítem 59, prototipo p59).
 * GET  ?vista=valuacion | activacion | ajustes | movimientos&productoId=…&desde=AAAA-MM-DD&hasta=AAAA-MM-DD
 * POST { accion: 'activar', costos: {productoId: costo}, ajustarDiferencia }
 * POST { accion: 'ajuste', productoId, tipo: 'entrada'|'salida', motivo, cantidad, costo?, fecha, detalle?, cuentaId? }
 */

const clean = (v: unknown) => String(v ?? '').trim();
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

async function authorize(request: NextRequest, companyId: string, accion: string) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw Object.assign(new Error('No autorizado.'), { status: 401 });
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  await requireActiveSession(request, decoded.uid);
  await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], `Tu rol no permite ${accion}.`);
  await requireCompanyPlan(companyId, 'basic', 'Inventario', accion);
  return decoded.uid;
}

function failure(error: any, fallback: string) {
  const denied = accessDeniedResponse(error);
  if (denied) return denied;
  if (error instanceof KardexError) return NextResponse.json({ error: error.message }, { status: error.status });
  const status = Number(error?.status);
  if (status === 401) return NextResponse.json({ error: error.message }, { status });
  // Errores contables con código (p. ej. período cerrado) son del usuario, no del servidor.
  if (error?.code && /^[A-Z]{3}-\d{3}$/.test(String(error.code))) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ error: safeErrorMessage(error, fallback) }, { status: 500 });
}

export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const companyId = clean(params.get('companyId'));
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    await authorize(request, companyId, 'ver el Kardex');
    const vista = clean(params.get('vista')) || 'valuacion';

    if (vista === 'valuacion') return NextResponse.json(await loadValuation(companyId));
    if (vista === 'activacion') return NextResponse.json(await previewActivation(companyId));
    if (vista === 'ajustes') {
      const [config, ajustes, cuentas] = await Promise.all([
        loadKardexConfig(companyId),
        listAdjustments(companyId),
        findKardexAccounts(companyId, ['merma', 'consumo', 'sobrante']),
      ]);
      return NextResponse.json({ config, ajustes, cuentas });
    }
    if (vista === 'movimientos') {
      const productoId = clean(params.get('productoId'));
      const desde = clean(params.get('desde'));
      const hasta = clean(params.get('hasta'));
      if (!productoId) return NextResponse.json({ error: 'Elige un producto.' }, { status: 400 });
      if ((desde && !FECHA.test(desde)) || (hasta && !FECHA.test(hasta))) return NextResponse.json({ error: 'Fechas no válidas.' }, { status: 400 });
      const [config, data] = await Promise.all([loadKardexConfig(companyId), listMovements(companyId, productoId, desde || undefined, hasta || undefined)]);
      return NextResponse.json({ config, ...data });
    }
    return NextResponse.json({ error: 'Vista no válida.' }, { status: 400 });
  } catch (error) {
    return failure(error, 'No se pudo cargar el Kardex.');
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    const accion = clean(body.accion);

    if (accion === 'activar') {
      const uid = await authorize(request, companyId, 'activar el Kardex');
      const costos: Record<string, number> = {};
      for (const [k, v] of Object.entries((body.costos ?? {}) as Record<string, unknown>)) {
        const n = Number(v);
        if (Number.isFinite(n) && n > 0 && n < 1e9) costos[String(k)] = n;
      }
      const result = await activateKardex(companyId, uid, { costos, ajustarDiferencia: body.ajustarDiferencia === true });
      return NextResponse.json({ success: true, ...result });
    }

    if (accion === 'cuenta-inventario') {
      const uid = await authorize(request, companyId, 'cambiar la cuenta de inventario');
      const cuenta = await setInventoryAccount(companyId, uid, clean(body.cuentaId));
      return NextResponse.json({ success: true, cuenta });
    }

    if (accion === 'stock-negativo') {
      await authorize(request, companyId, 'cambiar la regla de stock negativo');
      const permitir = body.permitir === true;
      await kardexConfigRef(adminDb.collection('companies').doc(companyId)).set({ permitirStockNegativo: permitir }, { merge: true });
      return NextResponse.json({ success: true, permitirStockNegativo: permitir });
    }

    if (accion === 'ajuste') {
      const uid = await authorize(request, companyId, 'registrar ajustes de inventario');
      const tipo = clean(body.tipo);
      if (tipo !== 'entrada' && tipo !== 'salida') return NextResponse.json({ error: 'Tipo de ajuste no válido.' }, { status: 400 });
      const result = await registerAdjustment(companyId, uid, {
        productoId: clean(body.productoId),
        tipo,
        motivo: clean(body.motivo),
        cantidad: Number(body.cantidad),
        costo: body.costo === undefined || body.costo === '' ? undefined : Number(body.costo),
        fecha: clean(body.fecha),
        detalle: clean(body.detalle),
        cuentaId: clean(body.cuentaId) || undefined,
      });
      return NextResponse.json({ success: true, ...result });
    }

    return NextResponse.json({ error: 'Acción no válida.' }, { status: 400 });
  } catch (error) {
    return failure(error, 'No se pudo completar la operación del Kardex.');
  }
}
