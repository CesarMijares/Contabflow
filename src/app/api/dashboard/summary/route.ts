import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';
import { requireCompanyRole } from '@/lib/api-access';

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
  const now = new Date();
  return parsed.getMonth() === now.getMonth() && parsed.getFullYear() === now.getFullYear();
};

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
    const [entriesSnap, invoicesSnap, purchasesSnap, receivablePaymentsSnap, payablePaymentsSnap] =
      await Promise.all([
        companyRef.collection('journal_entries').get(),
        companyRef.collection('facturas').get(),
        companyRef.collection('compras').get(),
        companyRef.collection('payments_receivable').get(),
        companyRef.collection('payments_payable').get(),
      ]);

    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    const previousMonthDate = new Date(currentYear, currentMonth - 1, 1);
    const previousMonth = previousMonthDate.getMonth();
    const previousYear = previousMonthDate.getFullYear();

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
    const previousMonthEntries = entries.filter((entry) => {
      if (!entry.date) return false;
      const entryDate = new Date(`${entry.date}T00:00:00`);
      return (
        !Number.isNaN(entryDate.getTime()) &&
        entryDate.getMonth() === previousMonth &&
        entryDate.getFullYear() === previousYear
      );
    });
    const currentMonthVolume = currentMonthEntries.reduce(
      (sum, entry) => sum + numberValue(entry.totals?.haber),
      0
    );
    const currentMonthExpenses = currentMonthEntries.reduce(
      (sum, entry) => sum + numberValue(entry.totals?.debe),
      0
    );
    const previousMonthVolume = previousMonthEntries.reduce(
      (sum, entry) => sum + numberValue(entry.totals?.haber),
      0
    );
    const growthPercentage =
      previousMonthVolume > 0
        ? ((currentMonthVolume - previousMonthVolume) / previousMonthVolume) * 100
        : currentMonthVolume > 0
          ? 100
          : null;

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
        : Math.max(toCents(purchase.total) - toCents(purchase.pagosTotal), 0);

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
      .filter((payment) => payment.status !== 'reversed' && isCurrentMonth(payment.date))
      .reduce((sum, payment) => sum + toCents(payment.amount), 0);
    const monthPaymentsCents = payablePaymentsSnap.docs
      .map((item) => item.data())
      .filter((payment) => payment.status !== 'reversed' && isCurrentMonth(payment.date))
      .reduce((sum, payment) => sum + toCents(payment.amount), 0);

    return NextResponse.json({
      monthlyTransactions: currentMonthEntries.length,
      growthPercentage,
      currentMonthIncome: currentMonthVolume,
      currentMonthExpenses,
      currentMonthBalance: currentMonthVolume - currentMonthExpenses,
      recentTransactions: entriesSnap.docs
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
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'No se pudo cargar el dashboard.' },
      { status: 500 }
    );
  }
}
