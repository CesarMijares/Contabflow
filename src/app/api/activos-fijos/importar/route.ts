import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { createAuditRecordAdmin } from '@/lib/audit-admin';
import { categoryFromText, suggestAccounts, validateAsset } from '@/lib/fixed-assets';
import { assetsFailure, authorizeAssets, checkAssetAccounts, clean, loadAssets } from '@/lib/fixed-assets-admin';

/**
 * Importa activos desde las filas de un Excel. Las cuentas se sugieren por categoría; si
 * alguna fila no es válida no se guarda nada y se devuelve el error de cada fila.
 */
const MAX_ROWS = 500;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const companyId = clean(body.companyId);
    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (!companyId) return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    if (!rows.length || rows.length > MAX_ROWS) return NextResponse.json({ error: `Envía entre 1 y ${MAX_ROWS} filas.` }, { status: 400 });
    const uid = await authorizeAssets(request, companyId, 'importar activos fijos');
    const { companyRef, accounts } = await loadAssets(companyId);

    const errors: Array<{ row: number; error: string }> = [];
    const valid: Array<Record<string, unknown>> = [];
    rows.forEach((raw: any, i: number) => {
      const row = Number(raw?.row) || i + 2;
      const categoria = categoryFromText(raw?.categoria);
      if (!categoria) {
        errors.push({ row, error: `Categoría «${clean(raw?.categoria)}» no reconocida.` });
        return;
      }
      const cuentas = suggestAccounts(categoria, accounts);
      const checked = validateAsset({
        ...cuentas,
        nombre: raw?.nombre,
        categoria,
        fechaUso: raw?.fechaUso,
        costo: raw?.costo,
        residual: raw?.residual ?? 0,
        vidaUtilMeses: Math.round(Number(raw?.vidaUtilAnios ?? 0) * 12),
        depAcumInicial: raw?.depAcumInicial ?? 0,
        compraRef: raw?.compraRef,
      });
      if ('error' in checked) {
        errors.push({ row, error: checked.error });
        return;
      }
      const accountError = checkAssetAccounts(checked.asset, accounts);
      if (accountError) {
        errors.push({ row, error: `${accountError} No encontramos cuentas para «${categoria}»: créalas o registra el activo a mano.` });
        return;
      }
      valid.push(checked.asset);
    });
    if (errors.length) return NextResponse.json({ error: `${errors.length} fila(s) con problemas. No se importó nada.`, errors }, { status: 400 });

    const batch = adminDb.batch();
    for (const asset of valid) {
      batch.set(companyRef.collection('activos_fijos').doc(), { ...asset, createdBy: uid, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    }
    await batch.commit();
    await createAuditRecordAdmin({ companyId, uid, action: 'create', module: 'activos-fijos', description: `Importó ${valid.length} activos fijos desde Excel.` });
    return NextResponse.json({ success: true, count: valid.length });
  } catch (error: any) {
    return assetsFailure(error, 'No se pudieron importar los activos.');
  }
}
