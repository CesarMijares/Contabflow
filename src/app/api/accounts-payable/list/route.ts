import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { moneyAccountsForScreen } from '@/lib/money-accounts-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

const clean = (value: unknown) => String(value ?? '').trim();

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
      'Tu rol no permite consultar cuentas por pagar.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Cuentas por Pagar', 'consultar saldos por pagar');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [purchasesSnap, accountsSnap] = await Promise.all([
      // Ítem 48: la pantalla muestra solo compras con saldo; las pagadas tienen saldo 0.
      companyRef.collection('compras').where('saldoPendiente', '>', 0).get(),
      companyRef.collection('chart_of_accounts').orderBy('code').get(),
    ]);

    const purchases = purchasesSnap.docs.map((docSnap) => {
      const data = docSnap.data();

      return {
        id: docSnap.id,
        proveedorId: clean(data.proveedorId),
        proveedorNombre: clean(data.proveedorNombre),
        proveedorRuc: clean(data.proveedorRuc),
        fecha: clean(data.fecha),
        fechaVencimiento: clean(data.fechaVencimiento) || null,
        esApertura: data.esApertura === true,
        numeroDocumento: clean(data.numeroDocumento) || null,
        formaPago: clean(data.formaPago) || null,
        estado: clean(data.estado),
        total: Number(data.total ?? 0),
        pagosTotal: Number(data.pagosTotal ?? 0),
        retencionesTotal: Number(data.retencionesTotal ?? 0),
        retencionNumero: clean(data.retencionNumero) || null,
        saldoPendiente:
          data.saldoPendiente == null ? undefined : Number(data.saldoPendiente ?? 0),
        journalEntryId: clean(data.journalEntryId) || null,
      };
    });

    const accounts = accountsSnap.docs.map((docSnap) => {
      const data = docSnap.data();

      return {
        id: docSnap.id,
        code: clean(data.code) || docSnap.id,
        name: clean(data.name),
        type: clean(data.type),
        isActive: data.isActive !== false,
        acceptsEntries: data.acceptsEntries,
      };
    });

    return NextResponse.json({ purchases, accounts, cuentasDinero: await moneyAccountsForScreen(companyId) });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar cuentas por pagar.') },
      { status: 500 }
    );
  }
}
