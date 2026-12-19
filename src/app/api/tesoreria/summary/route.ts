import { NextRequest, NextResponse } from 'next/server';
import { getByIds, whereIn } from '@/lib/firestore-batches';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

type TreasuryAccount = {
  id: string;
  tercero: string;
  referencia: string;
  vencimiento: string;
  monto: number;
  estado: 'Pendiente' | 'Pagado' | 'Cobrado';
};

const clean = (value: unknown) => String(value ?? '').trim();

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const decoded = await adminAuth.verifyIdToken(authHeader.split('Bearer ')[1]);
    const companyId = clean(request.nextUrl.searchParams.get('companyId'));

    if (!companyId) {
      return NextResponse.json({ error: 'Empresa obligatoria.' }, { status: 400 });
    }

    await requireCompanyRole(
      companyId,
      decoded.uid,
      ['owner', 'admin', 'accountant', 'contador'],
      'Tu rol no permite consultar tesoreria.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Tesoreria', 'consultar flujo de efectivo');

    const companyRef = adminDb.collection('companies').doc(companyId);
    // Ítem 47: primero el plan de cuentas; después solo las líneas de bancos, cobrar y pagar,
    // y los asientos a los que pertenecen. Antes se leían todas las líneas y todos los asientos.
    const accountsSnap = await companyRef.collection('chart_of_accounts').get();
    const accounts = accountsSnap.docs.map((docSnap) => {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        code: clean(data.code) || docSnap.id,
        name: clean(data.name),
        type: clean(data.type),
      };
    });
    const accountMap = new Map(accounts.map((account) => [account.code, account]));

    const bankCodes = new Set(
      accounts
        .filter((account) => account.type === 'ASSET' && account.name.toLowerCase().includes('banco'))
        .map((account) => account.code)
    );
    const receivableCodes = new Set(
      accounts
        .filter((account) => account.type === 'ASSET' && account.name.toLowerCase().includes('cobrar'))
        .map((account) => account.code)
    );
    const payableCodes = new Set(
      accounts
        .filter((account) => account.type === 'LIABILITY' && account.name.toLowerCase().includes('pagar'))
        .map((account) => account.code)
    );
    const relevant = accounts.filter((a) => bankCodes.has(a.code) || receivableCodes.has(a.code) || payableCodes.has(a.code));
    const linesCollection = companyRef.collection('journal_lines');
    const [byCode, byId] = await Promise.all([
      whereIn(linesCollection, 'accountCode', relevant.map((a) => a.code)),
      whereIn(linesCollection, 'accountId', relevant.map((a) => a.id)),
    ]);
    const lineDocs = [...new Map([...byCode, ...byId].map((d) => [d.id, d])).values()];
    const linesSnap = { docs: lineDocs };
    const entryDocs = await getByIds(companyRef.collection('journal_entries'), lineDocs.map((d) => clean(d.data().entryId)));

    const entryMap = new Map(
      entryDocs.map((docSnap) => {
        const data = docSnap.data() ?? {};
        return [
          docSnap.id,
          {
            id: docSnap.id,
            date: clean(data.date),
            description: clean(data.description),
          },
        ];
      })
    );

    let saldoBancos = 0;
    const cuentasPorCobrar: TreasuryAccount[] = [];
    const cuentasPorPagar: TreasuryAccount[] = [];

    for (const lineSnap of linesSnap.docs) {
      const line = lineSnap.data();
      const accountCode = clean(line.accountCode) || clean(line.accountId);
      const entry = entryMap.get(clean(line.entryId));
      const description = entry?.description || clean(line.accountName) || 'Movimiento contable';
      const reference = clean(line.entryId) || 'Sin referencia';
      const account = accountMap.get(accountCode);
      const normalizedName = (account?.name || clean(line.accountName)).toLowerCase();
      const debe = numberValue(line.debe);
      const haber = numberValue(line.haber);

      if (bankCodes.has(accountCode) || normalizedName.includes('banco')) {
        saldoBancos += debe - haber;
      }

      if (receivableCodes.has(accountCode) || normalizedName.includes('cobrar')) {
        const net = debe - haber;
        const monto = Math.abs(net);
        if (monto > 0) {
          cuentasPorCobrar.push({
            id: lineSnap.id,
            tercero: description,
            referencia: reference,
            vencimiento: entry?.date || '',
            monto,
            estado: net > 0 ? 'Pendiente' : 'Cobrado',
          });
        }
      }

      if (payableCodes.has(accountCode) || normalizedName.includes('pagar')) {
        const net = haber - debe;
        const monto = Math.abs(net);
        if (monto > 0) {
          cuentasPorPagar.push({
            id: lineSnap.id,
            tercero: description,
            referencia: reference,
            vencimiento: entry?.date || '',
            monto,
            estado: net > 0 ? 'Pendiente' : 'Pagado',
          });
        }
      }
    }

    return NextResponse.json({
      saldoBancos,
      cuentasPorCobrar,
      cuentasPorPagar,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar tesoreria.') },
      { status: 500 }
    );
  }
}
