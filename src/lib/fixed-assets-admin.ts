import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireActiveSession } from '@/lib/session-guard';
import type { DepreciationRun, FixedAsset } from '@/lib/fixed-assets';

/** Acceso y lectura compartidos por las rutas de activos fijos. */

export const clean = (value: unknown) => String(value ?? '').trim();

export async function authorizeAssets(request: NextRequest, companyId: string, action: string) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw Object.assign(new Error('No autorizado.'), { status: 401 });
  const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
  await requireActiveSession(request, decoded.uid);
  await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], `Tu rol no permite ${action}.`);
  await requireCompanyPlan(companyId, 'basic', 'Activos fijos', action);
  return decoded.uid;
}

export function assetsFailure(error: any, fallback: string) {
  const accessDenied = accessDeniedResponse(error);
  if (accessDenied) return accessDenied;
  if (error?.status === 401) return NextResponse.json({ error: error.message }, { status: 401 });
  if (error?.code && /^(ACC|FIS)-/.test(String(error.code))) {
    return NextResponse.json({ error: String(error.message).replace(/^Error Contable: /, '') }, { status: 400 });
  }
  return NextResponse.json({ error: safeErrorMessage(error, fallback) }, { status: 500 });
}

export async function loadAssets(companyId: string) {
  const companyRef = adminDb.collection('companies').doc(companyId);
  const [assetsSnap, runsSnap, accountsSnap] = await Promise.all([
    companyRef.collection('activos_fijos').get(),
    companyRef.collection('depreciaciones').get(),
    companyRef.collection('chart_of_accounts').get(),
  ]);
  const assets = assetsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FixedAsset, 'id'>) }));
  const runs = runsSnap.docs.map((d) => d.data() as DepreciationRun);
  const accounts = accountsSnap.docs.map((d) => {
    const a = d.data();
    return { id: d.id, code: clean(a.code), name: clean(a.name), type: clean(a.type), acceptsEntries: a.acceptsEntries, isActive: a.isActive };
  });
  return { companyRef, assets, runs, accounts };
}

/** Las tres cuentas de un activo deben existir, aceptar movimientos y ser del tipo correcto. */
export function checkAssetAccounts(
  asset: Pick<FixedAsset, 'cuentaActivoId' | 'cuentaDepAcumId' | 'cuentaGastoId'>,
  accounts: Array<{ id: string; type?: string; acceptsEntries?: boolean; isActive?: boolean }>
) {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const ok = (id: string, type: string) => {
    const a = byId.get(id);
    return !!a && a.type === type && a.acceptsEntries !== false && a.isActive !== false;
  };
  if (!ok(asset.cuentaActivoId, 'ASSET')) return 'La cuenta del activo debe ser de activo y aceptar movimientos.';
  if (!ok(asset.cuentaDepAcumId, 'ASSET')) return 'La depreciación acumulada debe ser una cuenta de activo (resta) que acepte movimientos.';
  if (!ok(asset.cuentaGastoId, 'EXPENSE')) return 'La cuenta de gasto debe ser de gastos y aceptar movimientos.';
  if (asset.cuentaActivoId === asset.cuentaDepAcumId) return 'La cuenta del activo y la de depreciación acumulada deben ser distintas.';
  return null;
}
