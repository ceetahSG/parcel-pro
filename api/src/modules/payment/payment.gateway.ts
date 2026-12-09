import env from '../../config/env.js';

export interface GatewaySessionInput {
  amountPoisha: number;
  transactionId: string;
  customer: {
    name: string;
    email: string;
    phone: string;
    addressLine: string;
    area: string;
    district: string;
    division: string;
  };
  parcel: {
    trackingId: string;
    weightGrams: number;
  };
}

export interface GatewaySession {
  gatewayPageUrl: string;
  sessionKey: string;
}

export interface GatewayTransaction {
  status: string;
  transactionId: string;
  amountPoisha: number;
  currency: string;
  validationId: string | null;
  bankTransactionId: string | null;
  cardType: string | null;
  cardBrand: string | null;
  riskLevel: string | null;
}

export interface PaymentGateway {
  createSession(input: GatewaySessionInput): Promise<GatewaySession>;
  validateTransaction(validationId: string): Promise<GatewayTransaction>;
  querySession(sessionKey: string): Promise<GatewayTransaction>;
}

export class GatewayConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GatewayConfigurationError';
  }
}

export class GatewayRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GatewayRequestError';
  }
}

export const formatPoishaAsTaka = (amountPoisha: number): string => {
  if (!Number.isSafeInteger(amountPoisha) || amountPoisha < 0) {
    throw new Error('Payment amount must be a non-negative integer number of poisha.');
  }
  const taka = Math.floor(amountPoisha / 100);
  const poisha = amountPoisha % 100;
  return `${taka}.${String(poisha).padStart(2, '0')}`;
};

export const parseTakaAsPoisha = (value: unknown): number | null => {
  if (typeof value !== 'string' || !/^\d{1,8}(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(amount) ? amount : null;
};

const gatewayOrigin =
  env.SSLCOMMERZ_MODE === 'production'
    ? 'https://securepay.sslcommerz.com'
    : 'https://sandbox.sslcommerz.com';

const getCredentials = (): { storeId: string; storePassword: string } => {
  if (!env.SSLCOMMERZ_STORE_ID || !env.SSLCOMMERZ_STORE_PASSWORD) {
    throw new GatewayConfigurationError('SSLCommerz credentials are not configured.');
  }
  return {
    storeId: env.SSLCOMMERZ_STORE_ID,
    storePassword: env.SSLCOMMERZ_STORE_PASSWORD,
  };
};

const readGatewayObject = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new GatewayRequestError('SSLCommerz returned an invalid response.');
  }
  return value as Record<string, unknown>;
};

const readString = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

const requestJson = async (url: URL, init: RequestInit): Promise<Record<string, unknown>> => {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new GatewayRequestError('Could not reach SSLCommerz.');
  }
  if (!response.ok) {
    throw new GatewayRequestError('SSLCommerz could not process the request.');
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new GatewayRequestError('SSLCommerz returned an invalid response.');
  }
  return readGatewayObject(body);
};

const parseTransaction = (body: Record<string, unknown>): GatewayTransaction => {
  const transactionId = readString(body.tran_id);
  const amountPoisha = parseTakaAsPoisha(body.amount);
  const currency = readString(body.currency_type) ?? readString(body.currency);
  if (!transactionId || amountPoisha === null || !currency) {
    throw new GatewayRequestError('SSLCommerz returned incomplete transaction details.');
  }
  return {
    status: readString(body.status) ?? '',
    transactionId,
    amountPoisha,
    currency,
    validationId: readString(body.val_id),
    bankTransactionId: readString(body.bank_tran_id),
    cardType: readString(body.card_type),
    cardBrand: readString(body.card_brand),
    riskLevel: readString(body.risk_level),
  };
};

const weightAsKg = (weightGrams: number): string => {
  const wholeKg = Math.floor(weightGrams / 1000);
  const grams = weightGrams % 1000;
  const fraction = String(grams).padStart(3, '0').replace(/0+$/, '');
  return fraction ? `${wholeKg}.${fraction}` : String(wholeKg);
};

const withinLimit = (value: string, limit: number): string => value.slice(0, limit);

const createSession = async (input: GatewaySessionInput): Promise<GatewaySession> => {
  const { storeId, storePassword } = getCredentials();
  if (!env.API_PUBLIC_URL || !env.FRONTEND_URL) {
    throw new GatewayConfigurationError('Payment callback URLs are not configured.');
  }
  if (input.amountPoisha < 1_000 || input.amountPoisha > 50_000_000) {
    throw new GatewayConfigurationError(
      'SSLCommerz accepts transactions from 10.00 to 500000.00 BDT.',
    );
  }

  const callbackBase = `${env.API_PUBLIC_URL}/api/v1/webhooks/sslcommerz`;
  const form = new URLSearchParams({
    store_id: storeId,
    store_passwd: storePassword,
    total_amount: formatPoishaAsTaka(input.amountPoisha),
    currency: 'BDT',
    tran_id: input.transactionId,
    product_category: 'Courier',
    product_name: `Parcel ${input.parcel.trackingId}`,
    product_profile: 'general',
    success_url: `${callbackBase}/success`,
    fail_url: `${callbackBase}/fail`,
    cancel_url: `${callbackBase}/cancel`,
    ipn_url: `${callbackBase}/ipn`,
    cus_name: withinLimit(input.customer.name, 50),
    cus_email: withinLimit(input.customer.email, 50),
    cus_add1: withinLimit(input.customer.addressLine, 50),
    cus_add2: withinLimit(input.customer.area, 50),
    cus_city: withinLimit(input.customer.district, 50),
    cus_state: withinLimit(input.customer.division, 50),
    cus_postcode: '0000',
    cus_country: 'Bangladesh',
    cus_phone: withinLimit(input.customer.phone, 20),
    shipping_method: 'Courier',
    num_of_item: '1',
    weight_of_items: weightAsKg(input.parcel.weightGrams),
    emi_option: '0',
  });

  const body = await requestJson(
    new URL(`${gatewayOrigin}/gwprocess/v4/api.php`),
    {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form,
    },
  );
  const gatewayPageUrl = readString(body.GatewayPageURL);
  const sessionKey = readString(body.sessionkey);
  if (body.status !== 'SUCCESS' || !gatewayPageUrl || !sessionKey) {
    throw new GatewayRequestError('SSLCommerz did not create a payment session.');
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(gatewayPageUrl);
  } catch {
    throw new GatewayRequestError('SSLCommerz returned an invalid payment URL.');
  }
  if (
    parsedUrl.protocol !== 'https:' ||
    parsedUrl.origin !== gatewayOrigin ||
    readString(body.tran_id) !== input.transactionId
  ) {
    throw new GatewayRequestError('SSLCommerz returned an unexpected payment session.');
  }

  return { gatewayPageUrl, sessionKey };
};

const validateTransaction = async (validationId: string): Promise<GatewayTransaction> => {
  const { storeId, storePassword } = getCredentials();
  const url = new URL(`${gatewayOrigin}/validator/api/validationserverAPI.php`);
  url.search = new URLSearchParams({
    val_id: validationId,
    store_id: storeId,
    store_passwd: storePassword,
    format: 'json',
  }).toString();
  return parseTransaction(await requestJson(url, { method: 'GET' }));
};

const querySession = async (sessionKey: string): Promise<GatewayTransaction> => {
  const { storeId, storePassword } = getCredentials();
  const url = new URL(`${gatewayOrigin}/validator/api/merchantTransIDvalidationAPI.php`);
  url.search = new URLSearchParams({
    sessionkey: sessionKey,
    store_id: storeId,
    store_passwd: storePassword,
    format: 'json',
  }).toString();
  return parseTransaction(await requestJson(url, { method: 'GET' }));
};

export const sslCommerzGateway: PaymentGateway = {
  createSession,
  validateTransaction,
  querySession,
};
