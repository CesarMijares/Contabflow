import { proximosVencimientos } from '@/lib/tax-calendar';
import type { DocumentReference } from 'firebase-admin/firestore';
import { getRemainingPlanDays, isPlanExpired, formatPlanDate } from '@/lib/billing';

export type StoredNotificationState = {
  isActive?: boolean;
  readBy?: string[];
};

export type OperationalNotification = {
  id: string;
  title: string;
  description: string;
  href: string | null;
  severity: 'info' | 'warning' | 'critical';
  isActive: boolean;
  readBy: string[];
  createdAt: string | null;
};

const clean = (value: unknown) => String(value ?? '').trim();

const normalizeText = (value: unknown) =>
  clean(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const numberValue = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const toCents = (value: unknown) => Math.round(numberValue(value) * 100);
const fromCents = (value: number) => value / 100;

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);

const readState = (
  storedById: Map<string, StoredNotificationState>,
  id: string
) => {
  const stored = storedById.get(id);
  return {
    isActive: stored?.isActive !== false,
    readBy: Array.isArray(stored?.readBy) ? stored.readBy.map(clean).filter(Boolean) : [],
  };
};

const invoiceBalanceCents = (invoice: FirebaseFirestore.DocumentData) =>
  invoice.saldoPendiente != null
    ? Math.max(toCents(invoice.saldoPendiente), 0)
    : Math.max(toCents(invoice.total) - toCents(invoice.cobrosTotal), 0);

const purchaseBalanceCents = (purchase: FirebaseFirestore.DocumentData) =>
  purchase.saldoPendiente != null
    ? Math.max(toCents(purchase.saldoPendiente), 0)
    : Math.max(toCents(purchase.total) - toCents(purchase.pagosTotal), 0);

function buildNotification(
  storedById: Map<string, StoredNotificationState>,
  notification: Omit<OperationalNotification, 'isActive' | 'readBy' | 'createdAt'>
): OperationalNotification {
  const state = readState(storedById, notification.id);
  return {
    ...notification,
    isActive: state.isActive,
    readBy: state.readBy,
    createdAt: null,
  };
}

export async function buildOperationalNotifications({
  companyRef,
  company,
  storedById,
}: {
  companyRef: DocumentReference;
  company: FirebaseFirestore.DocumentData;
  storedById: Map<string, StoredNotificationState>;
}) {
  const notifications: OperationalNotification[] = [];
  const remainingDays = getRemainingPlanDays(company.planExpiresAt);
  const expired = isPlanExpired(company.planExpiresAt);

  if (expired) {
    notifications.push(
      buildNotification(storedById, {
        id: 'system-plan-expired',
        title: 'Plan vencido',
        description: `Tu plan venció el ${formatPlanDate(company.planExpiresAt)}. Renueva para mantener el acceso completo.`,
        href: '/pricing',
        severity: 'critical',
      })
    );
  } else if (remainingDays !== null && [7, 3, 1].includes(remainingDays)) {
    notifications.push(
      buildNotification(storedById, {
        id: 'system-plan-expiring',
        title: 'Plan por vencer',
        description:
          remainingDays === 1
            ? 'Tu plan vence mañana. Renueva para evitar interrupciones.'
            : `Tu plan vence en ${remainingDays} días. Renueva con tiempo para evitar interrupciones.`,
        href: '/pricing',
        severity: 'warning',
      })
    );
  }

  const [invoicesSnap, purchasesSnap, firmaSnap] = await Promise.all([
    // Ítem 47: solo documentos con saldo; borradores y pagados tienen saldo 0.
    companyRef.collection('facturas').where('saldoPendiente', '>', 0).get(),
    companyRef.collection('compras').where('saldoPendiente', '>', 0).get(),
    companyRef.collection('config').doc('perfil_firma').get(),
  ]);

  const activeInvoices = invoicesSnap.docs
    .map((item) => item.data())
    .filter((invoice) => !normalizeText(`${invoice.estado} ${invoice.estadoPago}`).includes('anulad'));
  const pendingInvoices = activeInvoices.filter((invoice) => invoiceBalanceCents(invoice) > 0);
  const receivablesCents = pendingInvoices.reduce(
    (sum, invoice) => sum + invoiceBalanceCents(invoice),
    0
  );

  if (pendingInvoices.length > 0) {
    notifications.push(
      buildNotification(storedById, {
        id: 'system-receivables-pending',
        title: 'Cuentas por cobrar pendientes',
        description: `${pendingInvoices.length} factura${pendingInvoices.length === 1 ? '' : 's'} pendiente${pendingInvoices.length === 1 ? '' : 's'} por ${formatCurrency(fromCents(receivablesCents))}.`,
        href: '/cuentas-por-cobrar',
        severity: 'info',
      })
    );
  }

  const activePurchases = purchasesSnap.docs
    .map((item) => item.data())
    .filter((purchase) => !normalizeText(purchase.estado).includes('anulad'));
  const pendingPurchases = activePurchases.filter((purchase) => purchaseBalanceCents(purchase) > 0);
  const payablesCents = pendingPurchases.reduce(
    (sum, purchase) => sum + purchaseBalanceCents(purchase),
    0
  );

  if (pendingPurchases.length > 0) {
    notifications.push(
      buildNotification(storedById, {
        id: 'system-payables-pending',
        title: 'Cuentas por pagar pendientes',
        description: `${pendingPurchases.length} compra${pendingPurchases.length === 1 ? '' : 's'} pendiente${pendingPurchases.length === 1 ? '' : 's'} por ${formatCurrency(fromCents(payablesCents))}.`,
        href: '/cuentas-por-pagar',
        severity: 'warning',
      })
    );
  }

  const firma = firmaSnap.exists ? firmaSnap.data() ?? {} : {};
  const fiscalReady =
    clean(company.ruc || firma.ruc).length === 13 &&
    clean(company.legalName || firma.razon_social || company.name);

  if (!fiscalReady) {
    notifications.push(
      buildNotification(storedById, {
        id: 'system-fiscal-config-pending',
        title: 'Configuración fiscal incompleta',
        description: 'Completa RUC, razón social y datos del emisor para operar facturación y tributos con menos fricción.',
        href: '/configuracion-fiscal',
        severity: 'warning',
      })
    );
  }

  // Vencimientos tributarios por noveno dígito: se avisa desde 5 días antes.
  const ruc = clean(company.ruc || firma.ruc);
  if (ruc) {
    const fechaCorta = (fecha: string) => fecha.split('-').reverse().join('/');
    for (const vencimiento of proximosVencimientos({ ...firma, ruc }, { horizonteDias: 5 })) {
      notifications.push(
        buildNotification(storedById, {
          id: `system-tax-${vencimiento.id}`,
          title:
            vencimiento.diasRestantes === 0
              ? 'Vence hoy una declaración'
              : `Vence en ${vencimiento.diasRestantes} día${vencimiento.diasRestantes === 1 ? '' : 's'}`,
          description: `${vencimiento.titulo}: vence el ${fechaCorta(vencimiento.vence)} según el noveno dígito de tu RUC. Confirma la fecha en SRI en línea.`,
          href: '/tributos-sri',
          severity: vencimiento.diasRestantes <= 1 ? 'critical' : 'warning',
        })
      );
    }
  }

  return notifications.filter((notification) => notification.isActive !== false);
}
