import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';

type AccountData = {
  id: string;
  code?: string;
  name?: string;
  type?: string;
  isActive?: boolean;
  acceptsEntries?: boolean;
};

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const roundMoney = (value: unknown) => Math.round(numberValue(value) * 100) / 100;

const normalizeText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

async function findAccount(
  companyId: string,
  matcher: (account: AccountData) => boolean,
  fallbackType?: string
) {
  const snap = await adminDb
    .collection('companies')
    .doc(companyId)
    .collection('chart_of_accounts')
    .get();

  const accounts: AccountData[] = snap.docs
    .map((item) => ({ id: item.id, ...(item.data() as Omit<AccountData, 'id'>) }))
    .filter((account) => account.isActive !== false && account.acceptsEntries !== false);

  const direct = accounts.find(matcher);
  if (direct) return direct;
  if (!fallbackType) return null;
  return accounts.find((account) => account.type === fallbackType) ?? null;
}

function validateEntry(lines: Array<{ debe: number; haber: number }>) {
  const totals = lines.reduce(
    (sum, line) => ({
      debe: sum.debe + roundMoney(line.debe),
      haber: sum.haber + roundMoney(line.haber),
    }),
    { debe: 0, haber: 0 }
  );

  if (Math.abs(totals.debe - totals.haber) > 0.01) {
    throw new Error('El asiento automatico de la factura esta descuadrado.');
  }

  return totals;
}

function buildInvoiceNumber(currentCount: number) {
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('');

  return `FAC-${stamp}-${String(currentCount + 1).padStart(4, '0')}`;
}

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const body = await request.json();

    const companyId = String(body.companyId || '').trim();
    const cliente = body.cliente ?? {};
    const fechaEmision = String(body.fechaEmision || '').trim();
    const formaPago = String(body.formaPago || '').trim();
    const observaciones = String(body.observaciones || '').trim();
    const items = Array.isArray(body.items) ? body.items : [];
    const subtotal = roundMoney(body.subtotal);
    const descuentoTotal = roundMoney(body.descuentoTotal);
    const ivaTotal = roundMoney(body.ivaTotal);
    const total = roundMoney(body.total);

    if (!companyId || !cliente.id || !fechaEmision || items.length === 0 || total <= 0) {
      return NextResponse.json(
        { error: 'Empresa, cliente, fecha, detalle y total son obligatorios.' },
        { status: 400 }
      );
    }

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite crear facturas.');
    await requireCompanyPlan(companyId, 'basic', 'Facturacion', 'crear facturas');

    const receivableAccount = await findAccount(
      companyId,
      (account) => {
        const name = normalizeText(String(account.name || ''));
        return name.includes('cuentas por cobrar') || name.includes('clientes');
      },
      'ASSET'
    );
    const salesAccount = await findAccount(
      companyId,
      (account) => {
        const name = normalizeText(String(account.name || ''));
        return name.includes('ventas') || name.includes('ingresos');
      },
      'INCOME'
    );
    const ivaAccount = await findAccount(
      companyId,
      (account) => {
        const name = normalizeText(String(account.name || ''));
        return name.includes('iva') && (name.includes('venta') || name.includes('pagar'));
      },
      'LIABILITY'
    );

    if (!receivableAccount || !salesAccount || (ivaTotal > 0 && !ivaAccount)) {
      return NextResponse.json(
        { error: 'Faltan cuentas contables para Cuentas por Cobrar, Ventas o IVA en ventas.' },
        { status: 400 }
      );
    }

    const companyRef = adminDb.collection('companies').doc(companyId);
    const invoicesSnap = await companyRef.collection('facturas').get();
    const invoiceRef = companyRef.collection('facturas').doc();
    const entryRef = companyRef.collection('journal_entries').doc();
    const auditRef = companyRef.collection('auditoria').doc();
    const numero = buildInvoiceNumber(invoicesSnap.size);

    const lines = [
      {
        accountId: receivableAccount.id,
        accountCode: receivableAccount.code || receivableAccount.id,
        accountName: receivableAccount.name || 'Cuentas por Cobrar',
        debe: total,
        haber: 0,
      },
      {
        accountId: salesAccount.id,
        accountCode: salesAccount.code || salesAccount.id,
        accountName: salesAccount.name || 'Ventas',
        debe: 0,
        haber: subtotal,
      },
      ...(ivaTotal > 0 && ivaAccount
        ? [
            {
              accountId: ivaAccount.id,
              accountCode: ivaAccount.code || ivaAccount.id,
              accountName: ivaAccount.name || 'IVA en ventas',
              debe: 0,
              haber: ivaTotal,
            },
          ]
        : []),
    ];
    const totals = validateEntry(lines);

    await adminDb.runTransaction(async (tx) => {
      tx.set(invoiceRef, {
        numero,
        clienteId: cliente.id,
        clienteNombre: cliente.nombre || '',
        clienteIdentificacion: cliente.ruc || '',
        clienteEmail: cliente.email || '',
        clienteDireccion: cliente.direccion || '',
        fechaEmision,
        formaPago,
        observaciones,
        subtotal,
        descuentoTotal,
        ivaTotal,
        total,
        cobrosTotal: 0,
        saldoPendiente: total,
        estado: 'Borrador',
        estadoPago: 'Pendiente',
        estadoSRI: 'No enviado',
        accountingStatus: 'contabilizado',
        journalEntryId: entryRef.id,
        items: items.map((item: any) => ({
          productoId: item.productoId || null,
          codigo: String(item.codigo || '').trim(),
          descripcion: String(item.descripcion || '').trim(),
          cantidad: numberValue(item.cantidad),
          precioUnitario: numberValue(item.precioUnitario),
          descuento: numberValue(item.descuento),
          tarifaIva: numberValue(item.tarifaIva),
          total: roundMoney(item.total),
        })),
        companyId,
        createdBy: decoded.uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.set(entryRef, {
        companyId,
        date: fechaEmision,
        description: `Factura a cliente ${cliente.nombre || ''} ${numero}`,
        status: 'POSTED',
        reference: {
          module: 'facturacion',
          operationId: invoiceRef.id,
        },
        ref: {
          module: 'facturacion',
          operationId: invoiceRef.id,
        },
        totals,
        lineCount: lines.length,
        isBalanced: true,
        validationErrors: [],
        createdBy: decoded.uid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      for (const line of lines) {
        tx.set(companyRef.collection('journal_lines').doc(), {
          entryId: entryRef.id,
          ...line,
          detalle: `Factura ${numero}`,
          createdAt: FieldValue.serverTimestamp(),
        });
      }

      tx.set(auditRef, {
        userId: decoded.uid,
        userName: decoded.email || 'Usuario',
        userEmail: decoded.email || '',
        userAvatar: '',
        action: 'CREAR',
        module: 'Facturacion',
        description: `Creo factura ${numero} para ${cliente.nombre || 'cliente'} por ${total.toFixed(2)} con asiento ${entryRef.id}.`,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    return NextResponse.json({
      success: true,
      invoiceId: invoiceRef.id,
      entryId: entryRef.id,
      numero,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo crear la factura.' },
      { status: 500 }
    );
  }
}
