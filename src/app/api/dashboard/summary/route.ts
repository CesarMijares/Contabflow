import { whereIn } from '@/lib/firestore-batches';
import type { CloseEntry, CloseLine } from '@/lib/fiscal-year-close';
import { monthlyResults } from '@/lib/monthly-results';
import { fechaDeValor, hoyEcuador } from '@/lib/fecha-ecuador';
import { accessDeniedResponse, safeErrorMessage } from '@/lib/http-error';
import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyRole } from '@/lib/api-access';
import { purchaseBalanceCents as computedPurchaseBalanceCents } from '@/lib/withholding';

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const toCents = (value: unknown) => Math.round(numberValue(value) * 100);
const fromCents = (value: number) => value / 100;

const normalizeText = (value: unknown) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const isCurrentMonth = (date: string | undefined) => {
  if (!date) return false;
  const parsed = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return false;
  const now = new Date(`${hoyEcuador()}T00:00:00`);
  return parsed.getMonth() === now.getMonth() && parsed.getFullYear() === now.getFullYear();
};

const parseLocalDate = (date: unknown) => {
  if (!date) return null;
  const parsed = new Date(`${String(date)}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const monthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

const monthLabel = (date: Date) =>
  date.toLocaleDateString('es-EC', {
    month: 'short',
    year: '2-digit',
  });

const documentDate = (document: FirebaseFirestore.DocumentData) =>
  parseLocalDate(
    document.fecha ||
      document.date ||
      document.fechaEmision ||
      document.issueDate ||
      (fechaDeValor(document.createdAt) ?? undefined)
  );

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    const decoded = await adminAuth.verifyIdToken(token);
    const companyId = String(request.nextUrl.searchParams.get('companyId') || '').trim();

    if (!companyId) {
      return NextResponse.json({ error: 'companyId es obligatorio.' }, { status: 400 });
    }

    await requireCompanyRole(companyId, decoded.uid, ['owner', 'admin', 'accountant', 'contador'], 'Tu rol no permite consultar el dashboard.');

    const companyRef = adminDb.collection('companies').doc(companyId);

    // "Hoy" en Ecuador, con la misma convención que parseLocalDate (medianoche local del servidor).
    const now = new Date(`${hoyEcuador()}T00:00:00`);
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    const previousMonthDate = new Date(currentYear, currentMonth - 1, 1);
    // Ítem 47: solo lo que el Resumen muestra. El gráfico cubre 6 meses; los saldos, solo documentos
    // con saldo pendiente (las facturas en borrador y las pagadas tienen saldo 0).
    const windowStart = `${monthKey(new Date(currentYear, currentMonth - 5, 1))}-01`;
    const [entriesSnap, recentSnap, invoicesSnap, purchasesSnap, receivablePaymentsSnap, payablePaymentsSnap] =
      await Promise.all([
        companyRef.collection('journal_entries').where('date', '>=', windowStart).get(),
        companyRef.collection('journal_entries').orderBy('date', 'desc').limit(20).get(),
        companyRef.collection('facturas').where('saldoPendiente', '>', 0).get(),
        companyRef.collection('compras').where('saldoPendiente', '>', 0).get(),
        companyRef.collection('payments_receivable').where('date', '>=', windowStart).get(),
        companyRef.collection('payments_payable').where('date', '>=', windowStart).get(),
      ]);

    const entries = entriesSnap.docs.map((item) => item.data());
    const currentMonthEntries = entries.filter((entry) => {
      if (!entry.date) return false;
      const entryDate = new Date(`${entry.date}T00:00:00`);
      return (
        !Number.isNaN(entryDate.getTime()) &&
        entryDate.getMonth() === currentMonth &&
        entryDate.getFullYear() === currentYear
      );
    });

    // Ingresos y gastos salen de las cuentas de resultado, no del total de cada asiento (H-24).
    const asientos = entriesSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CloseEntry, 'id'>) }));
    const [accountsSnap, lines] = await Promise.all([
      companyRef.collection('chart_of_accounts').get(),
      whereIn(companyRef.collection('journal_lines'), 'entryId', asientos.map((e) => e.id)),
    ]);
    const resultados = monthlyResults(
      accountsSnap.docs.map((d) => ({ id: d.id, code: String(d.data().code ?? ''), type: String(d.data().type ?? '') })),
      asientos,
      lines.map((d) => d.data() as CloseLine)
    );
    const delMes = resultados.get(monthKey(now)) ?? { incomeCents: 0, expensesCents: 0 };
    const currentMonthIncome = fromCents(delMes.incomeCents);
    const currentMonthExpenses = fromCents(delMes.expensesCents);
    const previousMonthIncome = fromCents(resultados.get(monthKey(previousMonthDate))?.incomeCents ?? 0);
    const growthPercentage =
      previousMonthIncome > 0 ? ((currentMonthIncome - previousMonthIncome) / previousMonthIncome) * 100 : null;

    const activeInvoices = invoicesSnap.docs
      .map((item) => item.data())
      .filter((invoice) => !normalizeText(`${invoice.estado} ${invoice.estadoPago}`).includes('anulad'));
    const activePurchases = purchasesSnap.docs
      .map((item) => item.data())
      .filter((purchase) => !normalizeText(purchase.estado).includes('anulad'));

    const invoiceBalanceCents = (invoice: FirebaseFirestore.DocumentData) =>
      invoice.saldoPendiente != null
        ? Math.max(toCents(invoice.saldoPendiente), 0)
        : Math.max(toCents(invoice.total) - toCents(invoice.cobrosTotal), 0);

    const purchaseBalanceCents = (purchase: FirebaseFirestore.DocumentData) =>
      purchase.saldoPendiente != null
        ? Math.max(toCents(purchase.saldoPendiente), 0)
        : computedPurchaseBalanceCents(purchase);

    const receivablesCents = activeInvoices.reduce(
      (sum, invoice) => sum + invoiceBalanceCents(invoice),
      0
    );
    const payablesCents = activePurchases.reduce(
      (sum, purchase) => sum + purchaseBalanceCents(purchase),
      0
    );
    const monthCollectionsCents = receivablePaymentsSnap.docs
      .map((item) => item.data())
      // La retención recibida baja el saldo, pero no es dinero cobrado (H-25).
      .filter((payment) => payment.status !== 'reversed' && payment.method !== 'retencion' && isCurrentMonth(payment.date))
      .reduce((sum, payment) => sum + toCents(payment.amount), 0);
    const monthPaymentsCents = payablePaymentsSnap.docs
      .map((item) => item.data())
      .filter((payment) => payment.status !== 'reversed' && isCurrentMonth(payment.date))
      .reduce((sum, payment) => sum + toCents(payment.amount), 0);

    const monthWindows = Array.from({ length: 6 }, (_, index) => {
      const date = new Date(currentYear, currentMonth - (5 - index), 1);
      return {
        key: monthKey(date),
        label: monthLabel(date),
        incomeCents: 0,
        expensesCents: 0,
        balanceCents: 0,
        collectionsCents: 0,
        paymentsCents: 0,
        receivablesCents: 0,
        payablesCents: 0,
        netExpectedCents: 0,
      };
    });
    const monthMap = new Map(monthWindows.map((month) => [month.key, month]));

    resultados.forEach((r, mes) => {
      const month = monthMap.get(mes);
      if (month) Object.assign(month, r);
    });

    receivablePaymentsSnap.docs
      .map((item) => item.data())
      .filter((payment) => payment.status !== 'reversed')
      .forEach((payment) => {
        const paymentDate = parseLocalDate(payment.date);
        if (!paymentDate) return;
        const month = monthMap.get(monthKey(paymentDate));
        if (!month) return;
        month.collectionsCents += toCents(payment.amount);
      });

    payablePaymentsSnap.docs
      .map((item) => item.data())
      .filter((payment) => payment.status !== 'reversed')
      .forEach((payment) => {
        const paymentDate = parseLocalDate(payment.date);
        if (!paymentDate) return;
        const month = monthMap.get(monthKey(paymentDate));
        if (!month) return;
        month.paymentsCents += toCents(payment.amount);
      });

    activeInvoices.forEach((invoice) => {
      const invoiceDate = documentDate(invoice);
      if (!invoiceDate) return;
      const month = monthMap.get(monthKey(invoiceDate));
      if (!month) return;
      month.receivablesCents += invoiceBalanceCents(invoice);
    });

    activePurchases.forEach((purchase) => {
      const purchaseDate = documentDate(purchase);
      if (!purchaseDate) return;
      const month = monthMap.get(monthKey(purchaseDate));
      if (!month) return;
      month.payablesCents += purchaseBalanceCents(purchase);
    });

    const monthlyChart = monthWindows.map((month) => {
      month.balanceCents = month.incomeCents - month.expensesCents;
      month.netExpectedCents = month.receivablesCents - month.payablesCents;

      return {
        month: month.label,
        receivables: fromCents(month.receivablesCents),
        payables: fromCents(month.payablesCents),
        netExpected: fromCents(month.netExpectedCents),
        monthCollections: fromCents(month.collectionsCents),
        monthPayments: fromCents(month.paymentsCents),
        income: fromCents(month.incomeCents),
        expenses: fromCents(month.expensesCents),
        balance: fromCents(month.balanceCents),
      };
    });

    return NextResponse.json({
      monthlyTransactions: currentMonthEntries.length,
      growthPercentage,
      currentMonthIncome,
      currentMonthExpenses,
      currentMonthBalance: fromCents(delMes.incomeCents - delMes.expensesCents),
      recentTransactions: recentSnap.docs
        .map((item) => {
          const entry = item.data();
          return {
            id: item.id,
            description: String(entry.description ?? ''),
            date: String(entry.date ?? ''),
            status: String(entry.status ?? 'DRAFT'),
            totals: {
              debe: numberValue(entry.totals?.debe),
              haber: numberValue(entry.totals?.haber),
            },
            createdAt:
              typeof entry.createdAt?.toDate === 'function'
                ? entry.createdAt.toDate().toISOString()
                : null,
          };
        })
        .sort((a, b) => {
          const dateDiff =
            new Date(`${b.date}T00:00:00`).getTime() -
            new Date(`${a.date}T00:00:00`).getTime();
          if (dateDiff !== 0) return dateDiff;
          return String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''));
        })
        .slice(0, 5),
      receivables: fromCents(receivablesCents),
      payables: fromCents(payablesCents),
      netExpected: fromCents(receivablesCents - payablesCents),
      monthCollections: fromCents(monthCollectionsCents),
      monthPayments: fromCents(monthPaymentsCents),
      pendingInvoices: activeInvoices.filter((invoice) => invoiceBalanceCents(invoice) > 0).length,
      pendingPurchases: activePurchases.filter((purchase) => purchaseBalanceCents(purchase) > 0).length,
      monthlyChart,
    });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    return NextResponse.json(
      { error: safeErrorMessage(error, 'No se pudo cargar el dashboard.') },
      { status: 500 }
    );
  }
}
