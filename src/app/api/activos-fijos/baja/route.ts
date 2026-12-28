import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { validateFiscalRules, writePostedEntry } from '@/lib/accounting-admin';
import { buildDisposal, postedByAsset } from '@/lib/fixed-assets';
import { assetsFailure, authorizeAssets, clean, loadAssets } from '@/lib/fixed-assets-admin';

/** M-28: baja o venta de un activo con su asiento de utilidad o pérdida. */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const id = clean(body.id);
    const fecha = clean(body.fecha);
    if (!companyId || !id || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
      return NextResponse.json({ error: 'Empresa, activo y fecha de baja obligatorios.' }, { status: 400 });
    }
    const uid = await authorizeAssets(request, companyId, 'dar de baja activos fijos');
    const { companyRef, assets, runs, accounts } = await loadAssets(companyId);
    const asset = assets.find((a) => a.id === id);
    if (!asset) return NextResponse.json({ error: 'El activo no existe.' }, { status: 404 });
    const built = buildDisposal(asset, postedByAsset(runs).get(id) ?? 0, {
      valorVenta: Number(body.valorVenta) || 0,
      cuentaCobroId: clean(body.cuentaCobroId) || null,
      cuentaResultadoId: clean(body.cuentaResultadoId),
    }, accounts);
    if ('error' in built) return NextResponse.json({ error: built.error }, { status: 400 });
    await validateFiscalRules(companyId, fecha, built.lines);
    const entryId = `baja-activo-${id}`;
    if ((await companyRef.collection('journal_entries').doc(entryId).get()).exists) {
      return NextResponse.json({ error: 'Este activo ya tiene asiento de baja.' }, { status: 409 });
    }
    await writePostedEntry(
      { companyId, date: fecha, description: `Baja de activo fijo «${asset.nombre}»`, reference: { module: 'activos-fijos', operationId: id }, lines: built.lines },
      uid,
      entryId
    );
    await companyRef.collection('journal_entries').doc(entryId).set({ createdAt: FieldValue.serverTimestamp() }, { merge: true });
    await companyRef.collection('activos_fijos').doc(id).update({
      bajaDesde: fecha.slice(0, 7),
      baja: { fecha, valorVenta: Number(body.valorVenta) || 0, valorLibros: built.valorLibros, resultado: built.resultado, entryId, by: uid },
      updatedAt: FieldValue.serverTimestamp(),
    });
    await createAuditRecordAdmin({
      companyId, uid, action: 'update', module: 'activos-fijos',
      description: `Dio de baja «${asset.nombre}» el ${fecha}: valor en libros ${built.valorLibros.toFixed(2)}, venta ${(Number(body.valorVenta) || 0).toFixed(2)}, ${built.resultado >= 0 ? 'utilidad' : 'pérdida'} ${Math.abs(built.resultado).toFixed(2)} (${entryId}).`,
    });
    return NextResponse.json({ success: true, entryId, valorLibros: built.valorLibros, resultado: built.resultado });
  } catch (error: any) {
    return assetsFailure(error, 'No se pudo dar de baja el activo.');
  }
}
