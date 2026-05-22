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

function buildAuthorizationHeader(bearerToken: string, format: string) {
  return format === 'compact' ? `Bearer${bearerToken}` : `Bearer ${bearerToken}`;
}

function buildAlternateAuthorizationHeader(bearerToken: string, format: string) {
  return format === 'compact' ? `Bearer ${bearerToken}` : `Bearer${bearerToken}`;
}

function isAuthorizationFailure(response: Response, raw: Record<string, any>) {
  const description = String(raw?.result?.description || raw?.error || '').toLowerCase();
  return response.status === 401 || description.includes('authorization failed');
}

function buildDatafastError(response: Response, raw: Record<string, any>) {
  const description = raw?.result?.description || raw?.error || 'No se pudo completar la operación Datafast.';

  if (isAuthorizationFailure(response, raw)) {
    return new Error(
      'Datafast rechazó las credenciales del comercio. Verifica que DATAFAST_ENTITY_ID, DATAFAST_BEARER_TOKEN, DATAFAST_BASE_URL y el ambiente pertenezcan al mismo set de pruebas.'
    );
  }

  return new Error(String(description));
}

export function getDatafastConfig() {
  const environment = (process.env.DATAFAST_ENV || 'test').trim().toLowerCase();
  const phase = (process.env.DATAFAST_PHASE || DATAFAST_DEFAULT_PHASE).trim();
  const baseUrl = (process.env.DATAFAST_BASE_URL || DATAFAST_DEFAULT_BASE_URL).replace(/\/+$/, '');
  const entityId = process.env.DATAFAST_ENTITY_ID?.trim();
  const rawAuthorization = process.env.DATAFAST_AUTHORIZATION;
  const authorizationFormat = (process.env.DATAFAST_AUTH_FORMAT || 'compact').trim().toLowerCase();
  const currency = (process.env.DATAFAST_CURRENCY || 'USD').trim().toUpperCase();
  const authSource = normalizeBearerToken(rawAuthorization)
    ? 'DATAFAST_AUTHORIZATION'
    : normalizeBearerToken(process.env.DATAFAST_BEARER_TOKEN)
      ? 'DATAFAST_BEARER_TOKEN'
      : null;
  const bearerToken =
    normalizeBearerToken(rawAuthorization) ||
    normalizeBearerToken(process.env.DATAFAST_BEARER_TOKEN);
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
    currency,
    entityId,
    bearerToken,
    authSource,
    authorizationFormat,
    mid,
    tid,
    eci,
    pserv,
    riskUserData,
    requiresPhaseTwoFields,
    authorizationHeader: bearerToken
      ? buildAuthorizationHeader(bearerToken, authorizationFormat)
      : '',
    alternateAuthorizationHeader: bearerToken
      ? buildAlternateAuthorizationHeader(bearerToken, authorizationFormat)
      : '',
    missing,
  };
}

function maskTail(value?: string | null, visible = 6) {
  const clean = String(value || '').trim();
  if (!clean) return null;
  return clean.length <= visible ? clean : clean.slice(-visible);
}

export function getDatafastDiagnostics() {
  const config = getDatafastConfig();

  return {
    environment: config.environment,
    phase: config.phase,
    baseUrl: config.baseUrl,
    currency: config.currency,
    entityIdLast6: maskTail(config.entityId),
    entityIdLength: config.entityId?.length || 0,
    hasToken: Boolean(config.bearerToken),
    tokenLast6: maskTail(config.bearerToken),
    tokenLength: config.bearerToken?.length || 0,
    authSource: config.authSource,
    authFormat: config.authorizationFormat,
    requiresPhaseTwoFields: config.requiresPhaseTwoFields,
    hasMid: Boolean(config.mid),
    hasTid: Boolean(config.tid),
    missing: config.missing,
    checklist: [
      'DATAFAST_ENTITY_ID y token deben pertenecer al mismo ambiente.',
      'DATAFAST_BASE_URL debe coincidir con test o producción.',
      'DATAFAST_AUTH_FORMAT puede requerir compact o standard según el set entregado.',
      'En fase 2 se requieren DATAFAST_MID y DATAFAST_TID.',
    ],
  };
}

export function isDatafastCredentialError(error: unknown) {
  return String((error as { message?: string })?.message || error)
    .toLowerCase()
    .includes('datafast rechazó las credenciales');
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

export function isDatafastPending(code?: string | null) {
  return ['000.200.000', '000.200.100'].includes(String(code || '').trim());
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

  const taxes = computeDatafastTaxes(input.amount);
  const merchantTransactionId = `cf_${input.companyId.slice(0, 8)}_${Date.now()}`;
  const { givenName, middleName, surname } = splitName(input.customerName);
  const resultUrl = new URL('/pricing/datafast-result', input.origin);
  resultUrl.searchParams.set('companyId', input.companyId);
  resultUrl.searchParams.set('transactionId', merchantTransactionId);

  const params = new URLSearchParams({
    entityId: config.entityId!,
    amount: money(taxes.total),
    currency: config.currency,
    paymentType: 'DB',
  });

  if (config.requiresPhaseTwoFields) {
    const plan = BILLING_PLANS[input.requestedPlan];

    params.set('merchantTransactionId', merchantTransactionId);
    params.set('customer.givenName', cleanAlphanumeric(givenName, 48));
    params.set('customer.middleName', cleanAlphanumeric(middleName, 50));
    params.set('customer.surname', cleanAlphanumeric(surname, 48));
    params.set('customer.ip', cleanAlphanumeric(input.customerIp || '127.0.0.1', 255));
    params.set('customer.merchantCustomerId', normalizeMerchantCustomerId(input.uid));
    params.set('customer.email', cleanAlphanumeric(input.email || 'cliente@contabflow.app', 128));
    params.set('customer.identificationDocType', 'IDCARD');
    params.set('customer.identificationDocId', normalizeIdentification(input.customerDocument));
    params.set('customer.phone', cleanAlphanumeric(input.customerPhone || '0999999999', 25));
    params.set('billing.street1', cleanAlphanumeric(input.companyName || 'ContabFlow', 100));
    params.set('billing.country', 'EC');
    params.set('shipping.street1', cleanAlphanumeric(input.companyName || 'ContabFlow', 100));
    params.set('shipping.country', 'EC');
    params.set('cart.items[0].name', cleanAlphanumeric(`Plan ${plan.name}`, 255));
    params.set('cart.items[0].description', cleanAlphanumeric(`Suscripcion mensual ${plan.name}`, 255));
    params.set('cart.items[0].price', money(taxes.total));
    params.set('cart.items[0].quantity', '1');
    params.set('customParameters[SHOPPER_MID]', config.mid!);
    params.set('customParameters[SHOPPER_TID]', config.tid!);
    params.set('customParameters[SHOPPER_ECI]', config.eci);
    params.set('customParameters[SHOPPER_PSERV]', config.pserv);
    params.set('customParameters[SHOPPER_VAL_BASE0]', money(taxes.base0));
    params.set('customParameters[SHOPPER_VAL_BASEIMP]', money(taxes.baseImp));
    params.set('customParameters[SHOPPER_VAL_IVA]', money(taxes.iva));
    params.set('customParameters[SHOPPER_VERSIONDF]', '2');
    params.set('risk.parameters[USER_DATA2]', cleanAlphanumeric(config.riskUserData, 30));
  }

  if (config.isTest && config.phase === '2') {
    params.set('testMode', 'EXTERNAL');
  }

  const checkoutUrl = `${config.baseUrl}/v1/checkouts`;
  let response = await fetch(checkoutUrl, {
    method: 'POST',
    headers: {
      Authorization: config.authorizationHeader,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params,
    cache: 'no-store',
  });

  let raw = (await response.json().catch(() => ({}))) as Record<string, any>;

  if (
    isAuthorizationFailure(response, raw) &&
    config.alternateAuthorizationHeader &&
    config.alternateAuthorizationHeader !== config.authorizationHeader
  ) {
    response = await fetch(checkoutUrl, {
      method: 'POST',
      headers: {
        Authorization: config.alternateAuthorizationHeader,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params,
      cache: 'no-store',
    });

    raw = (await response.json().catch(() => ({}))) as Record<string, any>;
  }

  if (!response.ok || !raw.id) {
    throw buildDatafastError(response, raw);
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

  const statusUrl = url.toString();
  let response = await fetch(statusUrl, {
    method: 'GET',
    headers: {
      Authorization: config.authorizationHeader,
    },
    cache: 'no-store',
  });

  let raw = (await response.json().catch(() => ({}))) as Record<string, any>;

  if (
    isAuthorizationFailure(response, raw) &&
    config.alternateAuthorizationHeader &&
    config.alternateAuthorizationHeader !== config.authorizationHeader
  ) {
    response = await fetch(statusUrl, {
      method: 'GET',
      headers: {
        Authorization: config.alternateAuthorizationHeader,
      },
      cache: 'no-store',
    });

    raw = (await response.json().catch(() => ({}))) as Record<string, any>;
  }

  if (isAuthorizationFailure(response, raw)) {
    throw buildDatafastError(response, raw);
  }

  if (!response.ok) {
    const description = raw?.result?.description || raw?.error || 'No se pudo consultar la transacción Datafast.';
    throw new Error(description);
  }

  return raw;
}
