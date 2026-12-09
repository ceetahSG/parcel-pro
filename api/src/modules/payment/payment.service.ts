import { createHash } from 'node:crypto';
import {
  ERROR_CODES,
  PAYMENT_KINDS,
  PARCEL_STATUSES,
  type PaymentEventType,
} from '../../constants/index.js';
import type { AuthUser } from '../auth/auth.types.js';
import { AppError } from '../../utils/errors.js';
import {
  GatewayConfigurationError,
  GatewayRequestError,
  type GatewayTransaction,
  type PaymentGateway,
  sslCommerzGateway,
} from './payment.gateway.js';
import {
  getPaymentStore,
  type GatewayOutcomeInput,
  type PaymentRecord,
  type PaymentStore,
  type PaymentSummary,
} from './payment.repo.js';

export interface PaymentActor {
  userId: string;
  branchId: string;
}

export interface PaymentInitiationResult {
  paymentId: string;
  status: string;
  amountPoisha: number;
  currency: string;
  gatewayUrl: string | null;
  attemptNo: number;
}

export interface SafePaymentStatus extends PaymentSummary {
  kind: string;
  method: string;
}

export interface PaymentGatewayCallbackResult {
  parcelId: string | null;
}

const notFound = (): AppError =>
  new AppError(404, ERROR_CODES.NOT_FOUND, 'Resource not found.');

const paymentAlreadyCompleted = (): AppError =>
  new AppError(
    409,
    ERROR_CODES.PAYMENT_ALREADY_COMPLETED,
    'This parcel has already been paid.',
  );

const gatewayError = (error: unknown): AppError => {
  if (error instanceof GatewayConfigurationError) {
    return new AppError(
      503,
      ERROR_CODES.CONFIGURATION_ERROR,
      'Online payment is not configured. Please contact support.',
    );
  }
  if (error instanceof GatewayRequestError) {
    return new AppError(502, ERROR_CODES.GATEWAY_ERROR, error.message);
  }
  return new AppError(
    502,
    ERROR_CODES.GATEWAY_ERROR,
    'SSLCommerz could not start the payment. Please try again.',
  );
};

const toPaymentInitiation = (payment: PaymentRecord): PaymentInitiationResult => ({
  paymentId: String(payment._id),
  status: payment.status,
  amountPoisha: payment.amountPoisha,
  currency: payment.currency,
  gatewayUrl: payment.gatewayPageUrl,
  attemptNo: payment.attemptNo,
});

const safePaymentStatus = (payment: PaymentRecord): SafePaymentStatus => ({
  id: String(payment._id),
  status: payment.status,
  amountPoisha: payment.amountPoisha,
  amountDuePoisha: payment.amountDuePoisha,
  currency: payment.currency,
  attemptNo: payment.attemptNo,
  initiatedAt: payment.initiatedAt,
  paidAt: payment.paidAt,
  failedAt: payment.failedAt,
  cancelledAt: payment.cancelledAt,
  failureReason: payment.failureReason,
  kind: payment.kind,
  method: payment.method,
});

const eventPayload = (payload: unknown): Record<string, unknown> => {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return {};
  const allowed = new Set([
    'status',
    'tran_id',
    'val_id',
    'amount',
    'currency',
    'currency_type',
    'bank_tran_id',
    'card_type',
    'card_brand',
    'risk_level',
    'sessionkey',
  ]);
  return Object.fromEntries(
    Object.entries(payload)
      .filter(
        (entry): entry is [string, string | number | boolean] =>
          allowed.has(entry[0]) &&
          ['string', 'number', 'boolean'].includes(typeof entry[1]),
      )
      .map(([key, value]) => [key, String(value).slice(0, 200)]),
  );
};

const stringField = (payload: Record<string, unknown>, key: string): string | null => {
  const value = payload[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
};

const callbackEventId = (
  eventType: PaymentEventType,
  payload: Record<string, unknown>,
): string =>
  createHash('sha256')
    .update(JSON.stringify([eventType, Object.entries(payload).sort(([a], [b]) => a.localeCompare(b))]))
    .digest('hex');

const verifiedTransactionMatches = (
  payment: PaymentRecord,
  transaction: GatewayTransaction,
): boolean =>
  transaction.transactionId === payment.transactionId &&
  transaction.amountPoisha === payment.amountDuePoisha &&
  transaction.currency === 'BDT';

const outcomeFromTransaction = (
  transaction: GatewayTransaction,
  payment: PaymentRecord,
  eventType: PaymentEventType,
): GatewayOutcomeInput | null => {
  if (!verifiedTransactionMatches(payment, transaction)) {
    return {
      paymentId: String(payment._id),
      status: 'FAILED',
      verified: true,
      gatewayStatus: transaction.status,
      validationId: transaction.validationId,
      bankTransactionId: transaction.bankTransactionId,
      amountPoisha: transaction.amountPoisha,
      currency: transaction.currency,
      failureReason: 'Verified gateway amount or currency did not match the payment.',
    };
  }

  if (transaction.status === 'VALID' || transaction.status === 'VALIDATED') {
    return {
      paymentId: String(payment._id),
      status: 'PAID',
      verified: true,
      gatewayStatus: transaction.status,
      validationId: transaction.validationId,
      bankTransactionId: transaction.bankTransactionId,
      cardType: transaction.cardType,
      cardBrand: transaction.cardBrand,
      riskLevel: transaction.riskLevel,
      amountPoisha: transaction.amountPoisha,
      currency: transaction.currency,
    };
  }

  if (transaction.status === 'PENDING') {
    return {
      paymentId: String(payment._id),
      status: 'PENDING',
      verified: true,
      gatewayStatus: transaction.status,
      amountPoisha: transaction.amountPoisha,
      currency: transaction.currency,
    };
  }

  if (transaction.status === 'FAILED') {
    const cancelled = eventType === 'CANCEL_RETURN';
    return {
      paymentId: String(payment._id),
      status: cancelled ? 'CANCELLED' : 'FAILED',
      verified: true,
      gatewayStatus: transaction.status,
      amountPoisha: transaction.amountPoisha,
      currency: transaction.currency,
      failureReason: cancelled ? 'Customer cancelled the payment.' : 'Gateway payment failed.',
    };
  }

  return null;
};

const verifyCallback = async (
  payment: PaymentRecord,
  eventType: PaymentEventType,
  payload: Record<string, unknown>,
  gateway: PaymentGateway,
): Promise<GatewayOutcomeInput | null> => {
  const rawStatus = stringField(payload, 'status');
  const callbackValidationId = stringField(payload, 'val_id');
  const sessionKey = payment.gateway?.sessionKey;

  if (eventType === 'SUCCESS_RETURN' || rawStatus === 'VALID' || rawStatus === 'VALIDATED') {
    let validationId = callbackValidationId;
    if (!validationId && sessionKey) {
      const queried = await gateway.querySession(sessionKey);
      if (!verifiedTransactionMatches(payment, queried)) {
        return {
          paymentId: String(payment._id),
          status: 'FAILED',
          verified: true,
          gatewayStatus: queried.status,
          amountPoisha: queried.amountPoisha,
          currency: queried.currency,
          failureReason: 'Verified gateway amount or currency did not match the payment.',
        };
      }
      validationId = queried.validationId;
    }
    if (!validationId) return null;
    const validated = await gateway.validateTransaction(validationId);
    if (
      validated.validationId !== validationId ||
      validated.status !== 'VALID' && validated.status !== 'VALIDATED'
    ) {
      return null;
    }
    return outcomeFromTransaction(validated, payment, eventType);
  }

  if (!sessionKey) return null;
  const queried = await gateway.querySession(sessionKey);
  if (!verifiedTransactionMatches(payment, queried)) {
    return {
      paymentId: String(payment._id),
      status: 'FAILED',
      verified: true,
      gatewayStatus: queried.status,
      amountPoisha: queried.amountPoisha,
      currency: queried.currency,
      failureReason: 'Verified gateway amount or currency did not match the payment.',
    };
  }

  if (queried.status === 'VALID' || queried.status === 'VALIDATED') {
    if (!queried.validationId) return null;
    const validated = await gateway.validateTransaction(queried.validationId);
    if (
      validated.validationId !== queried.validationId ||
      validated.status !== 'VALID' && validated.status !== 'VALIDATED'
    ) {
      return null;
    }
    return outcomeFromTransaction(validated, payment, eventType);
  }

  if (queried.status === 'PENDING') {
    return outcomeFromTransaction(queried, payment, eventType);
  }

  if (queried.status === 'FAILED') {
    const cancelled = rawStatus === 'CANCELLED' || eventType === 'CANCEL_RETURN';
    return {
      paymentId: String(payment._id),
      status: cancelled ? 'CANCELLED' : 'FAILED',
      verified: true,
      gatewayStatus: queried.status,
      amountPoisha: queried.amountPoisha,
      currency: queried.currency,
      failureReason: cancelled ? 'Customer cancelled the payment.' : 'Gateway payment failed.',
    };
  }

  return null;
};

let activeGateway: PaymentGateway = sslCommerzGateway;

export const setPaymentGatewayForTesting = (gateway: PaymentGateway | null): void => {
  activeGateway = gateway ?? sslCommerzGateway;
};

export const initiatePrepaidPayment = async (input: {
  parcelId: string;
  customer: AuthUser;
  idempotencyKey: string;
  store?: PaymentStore;
  gateway?: PaymentGateway;
}): Promise<PaymentInitiationResult> => {
  const store = input.store ?? getPaymentStore();
  const gateway = input.gateway ?? activeGateway;
  const existing = await store.getPaymentByIdempotencyKey(input.idempotencyKey);
  if (existing) {
    if (
      String(existing.parcelId) !== input.parcelId ||
      String(existing.customerId) !== input.customer.id
    ) {
      throw new AppError(
        409,
        ERROR_CODES.IDEMPOTENCY_CONFLICT,
        'This Idempotency-Key was already used for a different payment.',
      );
    }
    return toPaymentInitiation(existing);
  }

  const parcel = await store.getCustomerParcel(input.parcelId, input.customer.id);
  if (!parcel) throw notFound();
  if (
    parcel.paymentMethod !== PAYMENT_KINDS.PREPAID ||
    parcel.status === PARCEL_STATUSES.CANCELLED
  ) {
    throw new AppError(
      409,
      ERROR_CODES.INVALID_STATE_TRANSITION,
      'This parcel is not eligible for prepaid payment.',
    );
  }
  if (
    parcel.paymentStatus === 'PAID' ||
    parcel.paymentStatus === 'REFUND_PENDING' ||
    parcel.paymentStatus === 'REFUNDED'
  ) {
    throw paymentAlreadyCompleted();
  }
  if (input.customer.email.length > 50) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      'The account email is too long for SSLCommerz. Update your email before paying.',
      [{ field: 'email', message: 'Must be at most 50 characters for the payment gateway.' }],
    );
  }

  let payment: PaymentRecord;
  try {
    payment = await store.createAttempt({
      parcel,
      customerId: input.customer.id,
      idempotencyKey: input.idempotencyKey,
      now: new Date(),
    });
  } catch (error) {
    const raced = await store.getPaymentByIdempotencyKey(input.idempotencyKey);
    if (
      raced &&
      String(raced.parcelId) === input.parcelId &&
      String(raced.customerId) === input.customer.id
    ) {
      return toPaymentInitiation(raced);
    }
    throw error;
  }

  try {
    const session = await gateway.createSession({
      amountPoisha: parcel.deliveryFeePoisha,
      transactionId: payment.transactionId ?? '',
      customer: {
        name: parcel.sender.name,
        email: input.customer.email,
        phone: parcel.sender.phone,
        addressLine: parcel.sender.addressLine,
        area: parcel.sender.area,
        district: parcel.sender.district,
        division: parcel.sender.division,
      },
      parcel: {
        trackingId: parcel.trackingId,
        weightGrams: parcel.weightGrams,
      },
    });
    const persisted = await store.setGatewaySession(String(payment._id), session);
    if (!persisted) throw new Error('Payment attempt disappeared during session creation.');
    return toPaymentInitiation(persisted);
  } catch (error) {
    await store.failInitiation(
      String(payment._id),
      error instanceof GatewayRequestError
        ? error.message
        : 'Payment session could not be created.',
      new Date(),
    );
    throw gatewayError(error);
  }
};

export const getPaymentStatus = async (input: {
  paymentId: string;
  user: AuthUser;
  store?: PaymentStore;
}): Promise<SafePaymentStatus> => {
  const payment = await (input.store ?? getPaymentStore()).getPaymentById(input.paymentId);
  if (!payment) throw notFound();
  if (input.user.role !== 'ADMIN' && String(payment.customerId) !== input.user.id) {
    throw notFound();
  }
  return safePaymentStatus(payment);
};

export const getLatestPrepaidPaymentSummary = async (input: {
  parcelId: string;
  customerId: string;
  store?: PaymentStore;
}): Promise<PaymentSummary | null> =>
  (input.store ?? getPaymentStore()).getLatestPaymentSummary(input.parcelId, input.customerId);

export const handleGatewayCallback = async (input: {
  eventType: PaymentEventType;
  payload: unknown;
  store?: PaymentStore;
  gateway?: PaymentGateway;
}): Promise<PaymentGatewayCallbackResult> => {
  const store = input.store ?? getPaymentStore();
  const gateway = input.gateway ?? activeGateway;
  const sanitized = eventPayload(input.payload);
  const providerEventId = callbackEventId(input.eventType, sanitized);
  const transactionId = stringField(sanitized, 'tran_id');
  const payment = transactionId ? await store.getPaymentByTransactionId(transactionId) : null;
  if (await store.isEventFinalized(providerEventId)) {
    return { parcelId: payment ? String(payment.parcelId) : null };
  }

  let outcome: GatewayOutcomeInput | null = null;
  if (payment) {
    try {
      outcome = await verifyCallback(payment, input.eventType, sanitized, gateway);
    } catch (error) {
      throw gatewayError(error);
    }
  }

  const verified = Boolean(outcome?.verified);
  const created = await store.createEvent({
    paymentId: payment ? String(payment._id) : null,
    eventType: input.eventType,
    providerEventId,
    signatureValid: verified,
    payload: sanitized,
  });
  if (created.duplicate && ['PROCESSED', 'IGNORED'].includes(created.event.processingStatus)) {
    return { parcelId: payment ? String(payment.parcelId) : null };
  }

  if (!payment || !outcome) {
    await store.updateEvent(providerEventId, {
      processingStatus: 'IGNORED',
      result: 'Gateway response could not be verified.',
      error: null,
    });
    return { parcelId: payment ? String(payment.parcelId) : null };
  }

  try {
    await store.applyGatewayOutcome(outcome, new Date());
  } catch (error) {
    await store.updateEvent(providerEventId, {
      processingStatus: 'ERROR',
      result: null,
      error: 'Payment confirmation could not be persisted.',
    });
    throw error;
  }

  const mismatch = Boolean(
    outcome.failureReason?.includes('amount or currency did not match'),
  );
  await store.updateEvent(providerEventId, {
    processingStatus: mismatch ? 'ERROR' : 'PROCESSED',
    result: mismatch ? null : `Payment attempt ${outcome.status.toLowerCase()}.`,
    error: mismatch ? 'Verified amount or currency did not match the payment.' : null,
  });
  return { parcelId: String(payment.parcelId) };
};

export const collectCodPayment = async (input: {
  parcelId: string;
  actor: PaymentActor;
  collectedAmountPoisha: number;
  store?: PaymentStore;
}) => {
  const store = input.store ?? getPaymentStore();
  return store.recordCodCollection({
    parcelId: input.parcelId,
    branchId: input.actor.branchId,
    operatorId: input.actor.userId,
    collectedAmountPoisha: input.collectedAmountPoisha,
    now: new Date(),
  });
};

export const paymentService = {
  initiatePrepaidPayment,
  getPaymentStatus,
  getLatestPrepaidPaymentSummary,
  handleGatewayCallback,
  collectCodPayment,
};
