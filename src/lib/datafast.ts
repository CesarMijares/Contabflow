import { BillingPlan, BILLING_PLANS } from '@/lib/billing';

export type DatafastCheckoutInput = {
  amount: number;
  requestedPlan: BillingPlan;
  companyId: string;
  companyName: string;
  uid: string;
  email: string;
  customerName?: string | null;
  customerDocument?: string | null;
  customerPhone?: string | null;
  customerIp?: string | null;
  origin: string;
};

export type DatafastCheckoutResult = {
  checkoutId: string;
  widgetUrl: string;
  shopperResultUrl: string;
  merchantTransactionId: string;
  raw: Record<string, any>;
};

const DATAFAST_DEFAULT_BASE_URL = 'https://eu-test.oppwa.com';
const DATAFAST_DEFAULT_ECI = '0103910';
const DATAFAST_DEFAULT_PSERV = '17913101';
const DATAFAST_DEFAULT_PHASE = '1';

function roundMoney(value: number) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function money(value: number) {
  return roundMoney(value).toFixed(2);
}

function cleanAlphanumeric(value: string, maxLength: number) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 .@_-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function splitName(fullName?: string | null) {
  const parts = cleanAlphanumeric(fullName || 'Cliente ContabFlow', 120).split(' ').filter(Boolean);
  return {
    givenName: parts[0] || 'Cliente',
    middleName: parts.length > 2 ? parts.slice(1, -1).join(' ').slice(0, 50) : 'ContabFlow',
    surname: parts.length > 1 ? parts[parts.length - 1] : 'ContabFlow',
  };
}

function normalizeIdentification(value?: string | null) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.slice(0, 10).padStart(10, '0');
}

function normalizeMerchantCustomerId(uid: string) {
  const value = cleanAlphanumeric(uid, 16);
  return value.padStart(Math.min(16, Math.max(1, value.length)), '0').slice(0, 16);
}

function normalizeBearerToken(value?: string | null) {
  return String(value || '')
    .trim()
    .replace(/^Bearer\s*/i, '')
    .trim();
}

function buildAuthorizationHeader(rawAuthorization: string | undefined, bearerToken: string, format: string) {
  if (rawAuthorization?.trim()) {
    return rawAuthorization.trim();
  }

  return format === 'compact' ? `Bearer${bearerToken}` : `Bearer ${bearerToken}`;
}

export function getDatafastConfig() {
  const environment = (process.env.DATAFAST_ENV || 'test').trim().toLowerCase();
  const phase = (process.env.DATAFAST_PHASE || DATAFAST_DEFAULT_PHASE).trim();
  const baseUrl = (process.env.DATAFAST_BASE_URL || DATAFAST_DEFAULT_BASE_URL).replace(/\/+$/, '');
  const entityId = process.env.DATAFAST_ENTITY_ID?.trim();
  const rawAuthorization = process.env.DATAFAST_AUTHORIZATION;
  const authorizationFormat = (process.env.DATAFAST_AUTH_FORMAT || 'standard').trim().toLowerCase();
  const bearerToken =
    normalizeBearerToken(process.env.DATAFAST_BEARER_TOKEN) ||
    normalizeBearerToken(rawAuthorization);
  const mid = process.env.DATAFAST_MID?.trim();
  const tid = process.env.DATAFAST_TID?.trim();
  const eci = process.env.DATAFAST_ECI?.trim() || DATAFAST_DEFAULT_ECI;
  const pserv = process.env.DATAFAST_PSERV?.trim() || DATAFAST_DEFAULT_PSERV;
  const riskUserData = process.env.DATAFAST_RISK_USER_DATA2?.trim() || 'ContabFlow';
  const requiresPhaseTwoFields = phase === '2' || environment === 'production';

  const missing = [
    ['DATAFAST_ENTITY_ID', entityId],
    ['DATAFAST_BEARER_TOKEN', bearerToken],
    ...(requiresPhaseTwoFields
      ? [
          ['DATAFAST_MID', mid],
          ['DATAFAST_TID', tid],
        ]
      : []),
  ]
    .filter(([, value]) => !value)
    .map(([key]) => key);

  return {
    environment,
    phase,
    isTest: environment !== 'production',
    baseUrl,
    entityId,
    bearerToken,
    mid,
    tid,
    eci,
    pserv,
    riskUserData,
    requiresPhaseTwoFields,
    authorizationHeader: bearerToken
      ? buildAuthorizationHeader(rawAuthorization, bearerToken, authorizationFormat)
      : '',
    missing,
  };
}

export function computeDatafastTaxes(amount: number) {
  const total = roundMoney(amount);
  const baseImp = roundMoney(total / 1.15);
  const iva = roundMoney(total - baseImp);

  return {
    base0: 0,
    baseImp,
    iva,
    total,
  };
}

export function isDatafastApproved(code?: string | null) {
  return ['000.000.000', '000.100.110', '000.100.112'].includes(String(code || '').trim());
}

export async function createDatafastCheckout(input: DatafastCheckoutInput): Promise<DatafastCheckoutResult> {
  const config = getDatafastConfig();

  if (config.missing.length > 0) {
    throw new Error(`Faltan variables de entorno Datafast: ${config.missing.join(', ')}.`);
  }

  if (!input.amount || input.amount <= 0) {
    throw new Error('El monto Datafast debe ser mayor a cero.');
  }

  if (config.isTest && input.amount > 50) {
    throw new Error('Datafast en pruebas no debe procesar montos mayores a $50. Usa un plan menor o configura un monto de prueba.');
  }

  const plan = BILLING_PLANS[input.requestedPlan];
  const taxes = computeDatafastTaxes(input.amount);
  const merchantTransactionId = `cf_${input.companyId.slice(0, 8)}_${Date.now()}`;
  const { givenName, middleName, surname } = splitName(input.customerName);
  const resultUrl = new URL('/pricing/datafast-result', input.origin);
  resultUrl.searchParams.set('companyId', input.companyId);
  resultUrl.searchParams.set('transactionId', merchantTransactionId);

  const params = new URLSearchParams({
    entityId: config.entityId!,
    amount: money(taxes.total),
    currency: 'USD',
    paymentType: 'DB',
    merchantTransactionId,
    'customer.givenName': cleanAlphanumeric(givenName, 48),
    'customer.middleName': cleanAlphanumeric(middleName, 50),
    'customer.surname': cleanAlphanumeric(surname, 48),
    'customer.ip': cleanAlphanumeric(input.customerIp || '127.0.0.1', 255),
    'customer.merchantCustomerId': normalizeMerchantCustomerId(input.uid),
    'customer.email': cleanAlphanumeric(input.email || 'cliente@contabflow.app', 128),
    'customer.identificationDocType': 'IDCARD',
    'customer.identificationDocId': normalizeIdentification(input.customerDocument),
    'customer.phone': cleanAlphanumeric(input.customerPhone || '0999999999', 25),
    'billing.street1': cleanAlphanumeric(input.companyName || 'ContabFlow', 100),
    'billing.country': 'EC',
    'shipping.street1': cleanAlphanumeric(input.companyName || 'ContabFlow', 100),
    'shipping.country': 'EC',
    'cart.items[0].name': cleanAlphanumeric(`Plan ${plan.name}`, 255),
    'cart.items[0].description': cleanAlphanumeric(`Suscripcion mensual ${plan.name}`, 255),
    'cart.items[0].price': money(taxes.total),
    'cart.items[0].quantity': '1',
    'customParameters[SHOPPER_VAL_BASE0]': money(taxes.base0),
    'customParameters[SHOPPER_VAL_BASEIMP]': money(taxes.baseImp),
    'customParameters[SHOPPER_VAL_IVA]': money(taxes.iva),
  });

  if (config.requiresPhaseTwoFields) {
    params.set('customParameters[SHOPPER_MID]', config.mid!);
    params.set('customParameters[SHOPPER_TID]', config.tid!);
    params.set('customParameters[SHOPPER_ECI]', config.eci);
    params.set('customParameters[SHOPPER_PSERV]', config.pserv);
    params.set('customParameters[SHOPPER_VERSIONDF]', '2');
    params.set('risk.parameters[USER_DATA2]', cleanAlphanumeric(config.riskUserData, 30));
  }

  if (config.isTest) {
    params.set('testMode', 'EXTERNAL');
  }

  const response = await fetch(`${config.baseUrl}/v1/checkouts`, {
    method: 'POST',
    headers: {
      Authorization: config.authorizationHeader,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params,
    cache: 'no-store',
  });

  const raw = (await response.json().catch(() => ({}))) as Record<string, any>;

  if (!response.ok || !raw.id) {
    const description = raw?.result?.description || raw?.error || 'No se pudo generar el checkout Datafast.';
    throw new Error(description);
  }

  return {
    checkoutId: String(raw.id),
    widgetUrl: `${config.baseUrl}/v1/paymentWidgets.js?checkoutId=${encodeURIComponent(String(raw.id))}`,
    shopperResultUrl: resultUrl.toString(),
    merchantTransactionId,
    raw,
  };
}

export async function getDatafastPaymentStatus(resourcePath: string) {
  const config = getDatafastConfig();

  if (config.missing.length > 0) {
    throw new Error(`Faltan variables de entorno Datafast: ${config.missing.join(', ')}.`);
  }

  if (!resourcePath.startsWith('/v1/')) {
    throw new Error('resourcePath Datafast inválido.');
  }

  const url = new URL(resourcePath, config.baseUrl);
  url.searchParams.set('entityId', config.entityId!);

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      Authorization: config.authorizationHeader,
    },
    cache: 'no-store',
  });

  const raw = (await response.json().catch(() => ({}))) as Record<string, any>;

  if (!response.ok) {
    const description = raw?.result?.description || raw?.error || 'No se pudo consultar la transacción Datafast.';
    throw new Error(description);
  }

  return raw;
}
