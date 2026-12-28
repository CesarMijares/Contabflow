import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { assetStatus, postedByAsset, validateAsset, type FixedAsset } from '@/lib/fixed-assets';
import { assetsFailure, authorizeAssets, checkAssetAccounts, clean, loadAssets } from '@/lib/fixed-assets-admin';

/** Activos fijos: listado, alta y edición. */

export async function GET(request: NextRequest) {
  try {
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    await authorizeAssets(request, companyId, 'consultar activos fijos');
    const { assets, runs, accounts } = await loadAssets(companyId);
    const posted = postedByAsset(runs);
    return NextResponse.json({
      assets: assets
        .map((a) => ({ ...a, ...assetStatus(a, posted.get(a.id) ?? 0), posted: posted.get(a.id) ?? 0 }))
        .sort((a, b) => a.fechaUso.localeCompare(b.fechaUso)),
      runs: runs
        .map((r) => ({ month: r.month, entryId: r.entryId, status: r.status, total: r.items.reduce((s, i) => s + i.monto, 0), count: r.items.length }))
        .sort((a, b) => b.month.localeCompare(a.month)),
      accounts: accounts.filter((a) => a.acceptsEntries !== false && a.isActive !== false && ['ASSET', 'EXPENSE', 'INCOME'].includes(a.type)),
    });
  } catch (error: any) {
    return assetsFailure(error, 'No se pudieron cargar los activos fijos.');
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    const uid = await authorizeAssets(request, companyId, 'registrar activos fijos');
    const checked = validateAsset(body);
    if ('error' in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
    const { companyRef, accounts } = await loadAssets(companyId);
    const accountError = checkAssetAccounts(checked.asset, accounts);
    if (accountError) return NextResponse.json({ error: accountError }, { status: 400 });
    const ref = companyRef.collection('activos_fijos').doc();
    await ref.set({ ...checked.asset, createdBy: uid, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    await createAuditRecordAdmin({ companyId, uid, action: 'create', module: 'activos-fijos', description: `Registró el activo «${checked.asset.nombre}» (${checked.asset.costo.toFixed(2)}).` });
    return NextResponse.json({ success: true, id: ref.id });
  } catch (error: any) {
    return assetsFailure(error, 'No se pudo registrar el activo.');
  }
}

/**
 * Edición. Si el activo ya tiene depreciación registrada solo cambian el nombre, la compra
 * vinculada y la baja: tocar montos o cuentas descuadraría lo ya contabilizado.
 */
export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const id = clean(body.id);
    if (!companyId || !id) return NextResponse.json({ error: 'Empresa y activo obligatorios.' }, { status: 400 });
    const uid = await authorizeAssets(request, companyId, 'editar activos fijos');
    const { companyRef, assets, runs, accounts } = await loadAssets(companyId);
    const current = assets.find((a) => a.id === id);
    if (!current) return NextResponse.json({ error: 'El activo no existe.' }, { status: 404 });
    const hasPosted = (postedByAsset(runs).get(id) ?? 0) > 0;
    const merged: Record<string, unknown> = hasPosted
      ? { ...current, nombre: body.nombre ?? current.nombre, compraRef: body.compraRef ?? current.compraRef, bajaDesde: body.bajaDesde === undefined ? current.bajaDesde : body.bajaDesde }
      : { ...current, ...body };
    const checked = validateAsset(merged);
    if ('error' in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
    const accountError = checkAssetAccounts(checked.asset, accounts);
    if (accountError) return NextResponse.json({ error: accountError }, { status: 400 });
    const changed: Partial<FixedAsset> = hasPosted
      ? { nombre: checked.asset.nombre, compraRef: checked.asset.compraRef, bajaDesde: checked.asset.bajaDesde }
      : checked.asset;
    await companyRef.collection('activos_fijos').doc(id).update({ ...changed, updatedAt: FieldValue.serverTimestamp() });
    await createAuditRecordAdmin({
      companyId,
      uid,
      action: 'update',
      module: 'activos-fijos',
      description: checked.asset.bajaDesde && !current.bajaDesde ? `Dio de baja «${checked.asset.nombre}» desde ${checked.asset.bajaDesde}.` : `Editó el activo «${checked.asset.nombre}».`,
    });
    return NextResponse.json({ success: true, limited: hasPosted });
  } catch (error: any) {
    return assetsFailure(error, 'No se pudo editar el activo.');
  }
}
