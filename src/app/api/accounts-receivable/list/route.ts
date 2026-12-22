import { NextRequest, NextResponse } from 'next/server';
import { invoiceHasReceivable } from '@/lib/invoice-status';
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
      'Tu rol no permite consultar cuentas por cobrar.'
    );
    await requireCompanyPlan(companyId, 'basic', 'Cuentas por Cobrar', 'consultar saldos por cobrar');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const [invoicesSnap, accountsSnap] = await Promise.all([
      // Ítem 48: la pantalla muestra solo facturas con saldo; borradores y pagadas tienen saldo 0.
      companyRef.collection('facturas').where('saldoPendiente', '>', 0).get(),
      companyRef.collection('chart_of_accounts').orderBy('code').get(),
    ]);

    // Cartera: solo facturas con cuenta por cobrar (los borradores no son deuda).
    const invoices = invoicesSnap.docs.filter((docSnap) => invoiceHasReceivable(docSnap.data())).map((docSnap) => {
      const data = docSnap.data();

      return {
        id: docSnap.id,
        clienteId: clean(data.clienteId),
        clienteNombre: clean(data.clienteNombre),
        clienteIdentificacion: clean(data.clienteIdentificacion),
        fechaEmision: clean(data.fechaEmision),
        fechaVencimiento: clean(data.fechaVencimiento) || null,
        esApertura: data.esApertura === true,
        numero: clean(data.numero) || null,
        estado: clean(data.estado),
        estadoPago: clean(data.estadoPago),
        estadoSRI: clean(data.estadoSRI),
        total: Number(data.total ?? 0),
        subtotal: Number(data.subtotal ?? 0),
        ivaTotal: Number(data.ivaTotal ?? 0),
        cobrosTotal: Number(data.cobrosTotal ?? 0),
        retencionesTotal: Number(data.retencionesTotal ?? 0),
        saldoPendiente:
          data.saldoPendiente == null ? undefined : Number(data.saldoPendiente ?? 0),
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

    return NextResponse.json({ invoices, accounts, cuentasDinero: await moneyAccountsForScreen(companyId) });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar cuentas por cobrar.') },
      { status: 500 }
    );
  }
}
