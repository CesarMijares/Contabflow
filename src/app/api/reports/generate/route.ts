import { countsInBooks } from '@/lib/fiscal-year-close';
import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyPlan, requireCompanyRole } from '@/lib/api-access';
import {
  getDefaultAccountNature,
  type ChartAccountNature,
  type ChartAccountType,
} from '@/lib/chart-of-accounts-import';

type ReportType =
  | 'libro-diario'
  | 'balance-comprobacion'
  | 'inventario'
  | 'proveedores'
  | 'clientes';

type ChartAccount = {
  id: string;
  code?: string;
  name?: string;
  type?: ChartAccountType;
  nature?: ChartAccountNature | null;
};

const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Borrador',
  POSTED: 'Publicado',
  REVERSED: 'Revertido',
};

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const dateInRange = (value: string | undefined, startDate: string, endDate: string) =>
  Boolean(value && value >= startDate && value <= endDate);

function getAccountNature(account?: ChartAccount) {
  if (!account?.type) return 'DEBIT';
  return account.nature ?? getDefaultAccountNature(account.type);
}

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const companyId = String(request.nextUrl.searchParams.get('companyId') || '').trim();
    const reportType = String(request.nextUrl.searchParams.get('reportType') || '').trim() as ReportType;
    const startDate = String(request.nextUrl.searchParams.get('startDate') || '').trim();
    const endDate = String(request.nextUrl.searchParams.get('endDate') || '').trim();

    if (!companyId || !reportType || !startDate || !endDate) {
      return NextResponse.json(
        { error: 'companyId, reportType, startDate y endDate son obligatorios.' },
        { status: 400 }
      );
    }

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite generar reportes.');
    await requireCompanyPlan(companyId, 'basic', 'Reportes', 'generar reportes');

    const companyRef = adminDb.collection('companies').doc(companyId);
    const companySnap = await companyRef.get();
    const company = companySnap.exists ? companySnap.data() ?? {} : {};

    let journalRows: any[] = [];
    let trialBalanceRows: any[] = [];
    let inventoryRows: any[] = [];
    let supplierRows: any[] = [];
    let customerRows: any[] = [];

    if (reportType === 'libro-diario' || reportType === 'balance-comprobacion') {
      const [entriesSnap, linesSnap, accountsSnap] = await Promise.all([
        companyRef.collection('journal_entries').get(),
        companyRef.collection('journal_lines').get(),
        companyRef.collection('chart_of_accounts').get(),
      ]);
      const entries = entriesSnap.docs
        .map((item) => ({ id: item.id, ...item.data() }))
        .filter((entry: any) => countsInBooks(entry.status) && dateInRange(entry.date, startDate, endDate))
        .sort((a: any, b: any) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
      const entryMap = new Map(entries.map((entry: any) => [entry.id, entry]));
      const accounts = accountsSnap.docs.map((item) => ({ id: item.id, ...(item.data() as Omit<ChartAccount, 'id'>) }));
      const accountMap = new Map(accounts.map((account) => [account.id, account]));
      const lines = linesSnap.docs.map((item) => ({ id: item.id, ...item.data() }));

      journalRows = lines
        .map((line: any) => {
          const entry: any = entryMap.get(line.entryId);
          if (!entry) return null;
          return {
            entryId: entry.id,
            date: entry.date ?? '',
            description: entry.description || 'Sin descripcion',
            account: `${line.accountCode || ''} ${line.accountName || 'Cuenta sin nombre'}`.trim(),
            debe: numberValue(line.debe),
            haber: numberValue(line.haber),
            status: STATUS_LABELS[entry.status ?? ''] ?? entry.status ?? 'Sin estado',
          };
        })
        .filter(Boolean)
        .sort((a: any, b: any) => b.date.localeCompare(a.date));

      const grouped = new Map<string, any>();
      for (const line of lines as any[]) {
        const entry: any = entryMap.get(line.entryId);
        if (!entry || !countsInBooks(entry.status)) continue;
        const accountKey = line.accountId || line.accountCode || 'sin-cuenta';
        const current = grouped.get(accountKey) ?? {
          code: line.accountCode || accountKey,
          account: line.accountName || 'Cuenta sin nombre',
          debe: 0,
          haber: 0,
          balance: 0,
        };
        current.debe += numberValue(line.debe);
        current.haber += numberValue(line.haber);
        const account = accountMap.get(accountKey);
        const nature = getAccountNature(account);
        current.balance = nature === 'DEBIT' ? current.debe - current.haber : current.haber - current.debe;
        grouped.set(accountKey, current);
      }
      trialBalanceRows = Array.from(grouped.values()).sort((a, b) => a.code.localeCompare(b.code, 'es'));
    }

    if (reportType === 'inventario' || reportType === 'proveedores') {
      const [productsSnap, suppliersSnap] = await Promise.all([
        companyRef.collection('productos').get(),
        companyRef.collection('proveedores').get(),
      ]);
      const products = productsSnap.docs.map((item) => ({ id: item.id, ...item.data() }));
      const suppliers = suppliersSnap.docs.map((item) => ({ id: item.id, ...item.data() }));

      inventoryRows = products
        .map((product: any) => {
          const quantity = numberValue(product.cantidad);
          const unitCost = numberValue(
            product.precio_compra_unitario ?? product.ultimo_precio_compra ?? product.precio_unitario
          );
          return {
            codigo: product.codigo || product.id,
            nombre: product.nombre || 'Producto sin nombre',
            categoria: product.categoria || 'Sin categoria',
            unidad: product.unidad_medida || 'unidad',
            cantidad: quantity,
            costoUnitario: unitCost,
            valor: quantity * unitCost,
            proveedores:
              product.proveedor_nombres?.join(', ') ||
              product.proveedor_principal_nombre ||
              'Sin proveedor',
          };
        })
        .sort((a: any, b: any) => a.categoria.localeCompare(b.categoria, 'es') || a.nombre.localeCompare(b.nombre, 'es'));

      supplierRows = suppliers
        .map((supplier: any) => ({
          nombre: supplier.razon_social || supplier.nombre || 'Proveedor sin nombre',
          ruc: supplier.ruc || '-',
          email: supplier.email || '-',
          telefono: supplier.telefono || '-',
          estado: supplier.activo === false ? 'Inactivo' : 'Activo',
          productos: products.filter((product: any) => (product.proveedor_ids ?? []).includes(supplier.id)).length,
        }))
        .sort((a: any, b: any) => a.nombre.localeCompare(b.nombre, 'es'));
    }

    if (reportType === 'clientes') {
      const customersSnap = await companyRef.collection('clientes').get();
      customerRows = customersSnap.docs
        .map((item) => {
          const customer: any = item.data();
          return {
            nombre: customer.razon_social || customer.nombre || 'Cliente sin nombre',
            ruc: customer.ruc || '-',
            email: customer.email || '-',
            telefono: customer.telefono || '-',
            estado: customer.activo === false ? 'Inactivo' : 'Activo',
          };
        })
        .sort((a: any, b: any) => a.nombre.localeCompare(b.nombre, 'es'));
    }

    const totals = {
      journalDebe: journalRows.reduce((sum, row) => sum + row.debe, 0),
      journalHaber: journalRows.reduce((sum, row) => sum + row.haber, 0),
      trialDebe: trialBalanceRows.reduce((sum, row) => sum + row.debe, 0),
      trialHaber: trialBalanceRows.reduce((sum, row) => sum + row.haber, 0),
      inventoryValue: inventoryRows.reduce((sum, row) => sum + row.valor, 0),
    };

    return NextResponse.json({
      company: {
        name: company.name ?? '',
        legalName: company.legalName ?? '',
        ruc: company.ruc ?? '',
        currency: company.currency ?? 'USD',
      },
      journalRows,
      trialBalanceRows,
      inventoryRows,
      supplierRows,
      customerRows,
      totals,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo generar el reporte.') },
      { status: 500 }
    );
  }
}
