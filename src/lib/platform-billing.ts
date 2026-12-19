import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase-admin';
import { BILLING_PLANS, type BillingPlan } from '@/lib/billing';
import { hoyEcuador } from '@/lib/fecha-ecuador';
import { INVOICE_DRAFT_COUNTER, formatInvoiceDraftNumber, reserveCounter } from '@/lib/document-counter';
import { paymentLabel, type InvoicePayment, type MedioPago } from '@/lib/invoice-payment';

/**
 * Facturas propias de ContabFlow por cada suscripción cobrada (punto 33).
 *
 * Cuando se confirma un pago (transferencia aprobada por el administrador o
 * pago Datafast aprobado), se crea un BORRADOR de factura dentro de la empresa
 * emisora de la plataforma (PLATFORM_BILLING_COMPANY_ID), con la empresa que
 * pagó como cliente. El administrador la revisa y la emite al SRI con el flujo
 * normal de facturación, que ya firma, autoriza, contabiliza y envía el correo.
 *
 * Cada cobro queda en platform_billing_invoices/{origen}_{idPago}: es el control
 * de que ningún cobro quede sin facturar y evita facturas duplicadas si el mismo
 * pago se confirma dos veces.
 *
 * El precio de los planes incluye IVA (igual que el cobro de Datafast).
 */

export const PLATFORM_IVA_TARIFA = 15;
export const PLATFORM_BILLING_LEDGER = 'platform_billing_invoices';

export type ChargeSource = 'manual' | 'datafast';

export type LedgerStatus = 'creada' | 'sin_emisor' | 'datos_incompletos' | 'error';

export type SubscriptionCharge = {
  source: ChargeSource;
  /** Id de la solicitud manual o de la transacción Datafast. */
  paymentId: string;
  /** Empresa que pagó la suscripción. */
  customerCompanyId: string;
  /** Usuario que pagó; su correo recibe la factura si la empresa no tiene uno. */
  customerUserId?: string | null;
  plan: BillingPlan;
  /** Monto cobrado, con IVA incluido. */
  amount: number;
  medio: MedioPago;
  periodStart: Date;
  periodEnd: Date;
  /** Referencia del pago (n.º de transferencia, autorización de la tarjeta). */
  reference?: string | null;
};

export type InvoiceDraftResult =
  | { status: 'creada'; invoiceId: string; numero: string }
  | { status: 'ya_existia'; invoiceId: string; numero: string }
  | { status: 'sin_emisor' }
  | { status: 'datos_incompletos'; faltantes: string[] };

const roundMoney = (value: number) => Math.round(value * 100) / 100;

export function platformBillingCompanyId(env: NodeJS.ProcessEnv = process.env) {
  const value = String(env.PLATFORM_BILLING_COMPANY_ID || '').trim();
  return value || null;
}

/**
 * Separa un total con IVA incluido en base e IVA de forma que base + IVA
 * reproduzca exactamente el total cobrado, con el IVA calculado como lo hace la
 * factura (base × tarifa, redondeado a centavos).
 */
export function splitIvaIncluded(total: number, tarifa = PLATFORM_IVA_TARIFA) {
  const target = roundMoney(total);
  const ivaDe = (base: number) => roundMoney((base * tarifa) / 100);
  const estimate = roundMoney(target / (1 + tarifa / 100));
  for (const delta of [0, 0.01, -0.01, 0.02, -0.02]) {
    const base = roundMoney(estimate + delta);
    const iva = ivaDe(base);
    if (roundMoney(base + iva) === target) return { base, iva, total: target };
  }
  // No existe una base que cuadre al centavo: se conserva la estimación y el
  // total de la factura diferirá en un centavo del cobro. No ocurre con los
  // precios actuales (lo verifican las pruebas).
  const iva = ivaDe(estimate);
  return { base: estimate, iva, total: roundMoney(estimate + iva) };
}

const fechaCorta = (date: Date) => {
  const [y, m, d] = hoyEcuador(date).split('-');
  return `${d}/${m}/${y}`;
};

export function subscriptionLineDescription(plan: BillingPlan, periodStart: Date, periodEnd: Date) {
  const info = BILLING_PLANS[plan];
  return `Suscripción ContabFlow plan ${info.name}, ${info.validityDays} días (del ${fechaCorta(periodStart)} al ${fechaCorta(periodEnd)})`;
}

export const ledgerId = (source: ChargeSource, paymentId: string) =>
  `${source}_${paymentId.replace(/[^A-Za-z0-9_-]/g, '_')}`.slice(0, 200);

type Customer = { nombre: string; ruc: string; email: string; direccion: string };

async function loadCustomer(charge: SubscriptionCharge): Promise<{ customer: Customer; faltantes: string[] }> {
  const companySnap = await adminDb.collection('companies').doc(charge.customerCompanyId).get();
  const company = (companySnap.data() || {}) as Record<string, any>;
  const ownerId = String(company.ownerId || charge.customerUserId || '');
  let email = String(company.email || company.billingEmail || '').trim();
  if (!email) {
    const userIds = [charge.customerUserId, ownerId].filter(Boolean) as string[];
    for (const uid of userIds) {
      const userSnap = await adminDb.collection('users').doc(uid).get();
      email = String(userSnap.data()?.email || '').trim();
      if (email) break;
    }
  }
  const customer: Customer = {
    nombre: String(company.legalName || company.firma?.razon_social || company.name || '').trim(),
    ruc: String(company.ruc || company.firma?.ruc || '').trim(),
    email,
    direccion: String(company.direccion || company.firma?.direccion_matriz || '').trim(),
  };
  const faltantes: string[] = [];
  if (!companySnap.exists) faltantes.push('empresa');
  if (!customer.nombre) faltantes.push('razón social');
  if (!/^\d{10}(\d{3})?$/.test(customer.ruc)) faltantes.push('RUC o cédula');
  if (!customer.email) faltantes.push('correo');
  return { customer, faltantes };
}

async function findOrCreateClient(issuerId: string, customer: Customer) {
  const clientes = adminDb.collection('companies').doc(issuerId).collection('clientes');
  const existing = await clientes.where('ruc', '==', customer.ruc).limit(1).get();
  if (!existing.empty) {
    const doc = existing.docs[0];
    // Mantiene al día los datos con los que se factura.
    await doc.ref.set(
      { nombre: customer.nombre, email: customer.email, direccion: customer.direccion, updatedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
    return doc.id;
  }
  const ref = await clientes.add({
    nombre: customer.nombre,
    tipoId: customer.ruc.length === 13 ? 'ruc' : 'cedula',
    ruc: customer.ruc,
    email: customer.email,
    telefono: '',
    direccion: customer.direccion,
    origen: 'suscripcion',
    companyId: issuerId,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return ref.id;
}

async function recordLedger(id: string, charge: SubscriptionCharge, data: Record<string, unknown>) {
  await adminDb
    .collection(PLATFORM_BILLING_LEDGER)
    .doc(id)
    .set(
      {
        source: charge.source,
        paymentId: charge.paymentId,
        customerCompanyId: charge.customerCompanyId,
        plan: charge.plan,
        amount: roundMoney(charge.amount),
        ...data,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
}

/**
 * Crea el borrador de la factura de un cobro de suscripción. Es idempotente: si el
 * cobro ya tiene factura, devuelve la existente. Si falta configuración o datos
 * del cliente, deja el cobro anotado como pendiente y se puede volver a llamar.
 */
export async function createSubscriptionInvoiceDraft(
  charge: SubscriptionCharge,
  { env = process.env, now = new Date() }: { env?: NodeJS.ProcessEnv; now?: Date } = {}
): Promise<InvoiceDraftResult> {
  const id = ledgerId(charge.source, charge.paymentId);
  const ledgerRef = adminDb.collection(PLATFORM_BILLING_LEDGER).doc(id);
  const previous = (await ledgerRef.get()).data();
  if (previous?.status === 'creada' && previous.invoiceId) {
    return { status: 'ya_existia', invoiceId: String(previous.invoiceId), numero: String(previous.numero || '') };
  }

  const issuerId = platformBillingCompanyId(env);
  if (!issuerId) {
    await recordLedger(id, charge, { status: 'sin_emisor' satisfies LedgerStatus });
    return { status: 'sin_emisor' };
  }

  const { customer, faltantes } = await loadCustomer(charge);
  if (faltantes.length) {
    await recordLedger(id, charge, { status: 'datos_incompletos' satisfies LedgerStatus, faltantes });
    return { status: 'datos_incompletos', faltantes };
  }

  const clienteId = await findOrCreateClient(issuerId, customer);
  const { base, iva, total } = splitIvaIncluded(charge.amount);
  const pago: InvoicePayment = { condicion: 'contado', medio: charge.medio, plazoDias: null };
  const fechaEmision = hoyEcuador(now);
  const item = {
    productoId: null,
    codigo: `SUSC-${charge.plan.toUpperCase()}`,
    descripcion: subscriptionLineDescription(charge.plan, charge.periodStart, charge.periodEnd),
    cantidad: 1,
    precioUnitario: base,
    descuento: 0,
    tarifaIva: PLATFORM_IVA_TARIFA,
    base,
    iva,
    total,
  };

  const companyRef = adminDb.collection('companies').doc(issuerId);
  const invoiceRef = companyRef.collection('facturas').doc(`susc_${id}`);
  const auditRef = companyRef.collection('auditoria').doc();
  const origen = charge.source === 'manual' ? 'transferencia o depósito' : 'Datafast';

  const result = await adminDb.runTransaction(async (tx) => {
    const fresh = await tx.get(ledgerRef);
    if (fresh.data()?.status === 'creada' && fresh.data()?.invoiceId) {
      return { status: 'ya_existia' as const, invoiceId: String(fresh.data()!.invoiceId), numero: String(fresh.data()!.numero || '') };
    }
    const counter = await reserveCounter(tx, companyRef, INVOICE_DRAFT_COUNTER);
    const numero = formatInvoiceDraftNumber(counter.value, fechaEmision.replace(/-/g, ''));
    counter.commit();

    tx.set(invoiceRef, {
      numero,
      clienteId,
      clienteNombre: customer.nombre,
      clienteIdentificacion: customer.ruc,
      clienteEmail: customer.email,
      clienteDireccion: customer.direccion,
      fechaEmision,
      formaPago: paymentLabel(pago),
      pago,
      fechaVencimiento: fechaEmision,
      observaciones: `Cobro por ${origen}${charge.reference ? `, referencia ${charge.reference}` : ''}.`,
      subtotal: base,
      descuentoTotal: 0,
      ivaTotal: iva,
      total,
      cobrosTotal: 0,
      saldoPendiente: 0,
      estado: 'Borrador',
      estadoPago: 'Pendiente',
      estadoSRI: 'No enviado',
      documentoFuenteUrl: null,
      documentoFuentePathname: null,
      documentoFuenteNombre: null,
      documentoFuenteContentType: null,
      accountingStatus: 'pendiente_autorizacion',
      journalEntryId: null,
      stockReservado: false,
      items: [item],
      suscripcion: {
        source: charge.source,
        paymentId: charge.paymentId,
        customerCompanyId: charge.customerCompanyId,
        plan: charge.plan,
        montoCobrado: roundMoney(charge.amount),
        periodoDesde: hoyEcuador(charge.periodStart),
        periodoHasta: hoyEcuador(charge.periodEnd),
      },
      companyId: issuerId,
      createdBy: 'sistema:suscripciones',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.set(auditRef, {
      userId: 'sistema',
      userName: 'Cobro de suscripciones',
      userEmail: '',
      userAvatar: '',
      action: 'CREAR',
      module: 'Facturacion',
      description: `Se creó el borrador de factura ${numero} por la suscripción ${BILLING_PLANS[charge.plan].name} de ${customer.nombre} (${total.toFixed(2)}).`,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.set(
      ledgerRef,
      {
        source: charge.source,
        paymentId: charge.paymentId,
        customerCompanyId: charge.customerCompanyId,
        plan: charge.plan,
        amount: roundMoney(charge.amount),
        status: 'creada' satisfies LedgerStatus,
        issuerCompanyId: issuerId,
        invoiceId: invoiceRef.id,
        numero,
        total,
        faltantes: FieldValue.delete(),
        error: FieldValue.delete(),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    return { status: 'creada' as const, invoiceId: invoiceRef.id, numero };
  });

  return result;
}

/**
 * Versión para usar dentro de la confirmación de un pago: nunca lanza, para que un
 * problema al facturar no deshaga ni bloquee la activación del plan. El error queda
 * en el control de cobros y en los logs.
 */
export async function createSubscriptionInvoiceDraftSafely(charge: SubscriptionCharge) {
  try {
    const result = await createSubscriptionInvoiceDraft(charge);
    if (result.status !== 'creada' && result.status !== 'ya_existia') {
      console.warn('Factura de suscripción pendiente', ledgerId(charge.source, charge.paymentId), result);
    }
    return result;
  } catch (error) {
    console.error('No se pudo crear la factura de la suscripción', ledgerId(charge.source, charge.paymentId), error);
    try {
      await recordLedger(ledgerId(charge.source, charge.paymentId), charge, {
        status: 'error' satisfies LedgerStatus,
        error: error instanceof Error ? error.message.slice(0, 500) : 'Error desconocido',
      });
    } catch {
      // Si tampoco se puede anotar, el log anterior es el respaldo.
    }
    return null;
  }
}

export function medioFromManualPayment(): MedioPago {
  // Transferencias y depósitos pasan por el sistema financiero (código SRI 20).
  return 'transferencia';
}

export function medioFromDatafast(paymentBrand: unknown): MedioPago {
  // Datafast no siempre distingue débito de crédito; sin dato se factura como crédito.
  const brand = String(paymentBrand || '').toUpperCase();
  return brand.includes('DEBIT') || brand === 'MAESTRO' || brand === 'ELECTRON' ? 'tarjeta_debito' : 'tarjeta_credito';
}
