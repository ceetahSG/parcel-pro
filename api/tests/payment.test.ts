import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import { Types } from 'mongoose';
import { AppError } from '../src/utils/errors.ts';
import type { AuthUser } from '../src/modules/auth/auth.types.ts';
import type { IPayment, IPaymentEvent } from '../src/modules/payment/payment.interface.ts';
import type {
  GatewayOutcomeInput,
  PaymentParcelRecord,
  PaymentRecord,
  PaymentStore,
} from '../src/modules/payment/payment.repo.ts';
import {
  GatewayRequestError,
  type GatewayTransaction,
  type PaymentGateway,
} from '../src/modules/payment/payment.gateway.ts';
import {
  getPaymentStatus,
  handleGatewayCallback,
  initiatePrepaidPayment,
} from '../src/modules/payment/payment.service.ts';
import { validateCodCollectionEligibility } from '../src/modules/payment/payment.repo.ts';

const customerId = new Types.ObjectId().toString();
const parcelId = new Types.ObjectId().toString();

const customer: AuthUser = {
  id: customerId,
  name: 'Customer One',
  email: 'customer@example.test',
  emailVerified: true,
  image: null,
  role: 'CUSTOMER',
  phone: null,
  employeeId: null,
  branchId: null,
  accountStatus: 'ACTIVE',
  lastLoginAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const parcel: PaymentParcelRecord = {
  id: parcelId,
  customerId,
  trackingId: 'PP123456789012',
  status: 'BOOKED',
  paymentMethod: 'PREPAID',
  paymentStatus: 'UNPAID',
  deliveryFeePoisha: 14_000,
  totalDuePoisha: 14_000,
  weightGrams: 1_500,
  sender: {
    name: 'Customer One',
    phone: '+8801712345678',
    addressLine: '12 Example Road',
    area: 'Dhanmondi',
    district: 'Dhaka',
    division: 'Dhaka',
  },
  destinationBranchId: new Types.ObjectId().toString(),
};

const makePayment = (overrides: Partial<IPayment> = {}): PaymentRecord => {
  const now = new Date();
  return {
    _id: new Types.ObjectId(),
    parcelId: new Types.ObjectId(parcelId),
    customerId: new Types.ObjectId(customerId),
    transactionId: `PP${randomUUID().replaceAll('-', '')}`,
    kind: 'PREPAID',
    method: 'SSLCOMMERZ',
    status: 'INITIATED',
    amountPoisha: parcel.deliveryFeePoisha,
    amountDuePoisha: parcel.deliveryFeePoisha,
    amountCollectedPoisha: null,
    currency: 'BDT',
    gateway: { name: 'SSLCOMMERZ' },
    gatewayPageUrl: null,
    idempotencyKey: randomUUID(),
    attemptNo: 1,
    initiatedAt: now,
    paidAt: null,
    failedAt: null,
    cancelledAt: null,
    failureReason: null,
    branchId: null,
    collectedByUserId: null,
    collectedAt: null,
    refund: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
};

const makeWorld = () => {
  const payments: PaymentRecord[] = [];
  const events = new Map<string, IPaymentEvent>();
  const outcomes: GatewayOutcomeInput[] = [];
  let latestParcel = parcel;
  const store: PaymentStore = {
    getCustomerParcel: async (id, ownerId) =>
      id === latestParcel.id && ownerId === latestParcel.customerId ? latestParcel : null,
    getPaymentById: async (id) => payments.find((payment) => String(payment._id) === id) ?? null,
    getPaymentByTransactionId: async (id) =>
      payments.find((payment) => payment.transactionId === id) ?? null,
    getPaymentByIdempotencyKey: async (key) =>
      payments.find((payment) => payment.idempotencyKey === key) ?? null,
    getLatestPayment: async (id, kind) =>
      payments
        .filter((payment) => String(payment.parcelId) === id && payment.kind === kind)
        .sort((left, right) => right.attemptNo - left.attemptNo)[0] ?? null,
    createAttempt: async ({ idempotencyKey, now }) => {
      const payment = makePayment({
        parcelId: new Types.ObjectId(latestParcel.id),
        customerId: new Types.ObjectId(latestParcel.customerId),
        transactionId: `PP${randomUUID().replaceAll('-', '')}`,
        idempotencyKey,
        attemptNo: Math.max(0, ...payments.map((item) => item.attemptNo)) + 1,
        initiatedAt: now,
      });
      payments.push(payment);
      return payment;
    },
    setGatewaySession: async (id, session) => {
      const payment = payments.find((item) => String(item._id) === id);
      if (!payment) return null;
      payment.status = 'PENDING';
      payment.gatewayPageUrl = session.gatewayPageUrl;
      payment.gateway = {
        ...(payment.gateway ?? { name: 'SSLCOMMERZ' }),
        sessionKey: session.sessionKey,
      };
      return payment;
    },
    failInitiation: async (id, reason, now) => {
      const payment = payments.find((item) => String(item._id) === id);
      if (!payment) return;
      payment.status = 'FAILED';
      payment.failureReason = reason;
      payment.failedAt = now;
    },
    isEventFinalized: async (id) => {
      const event = events.get(id);
      return event?.processingStatus === 'PROCESSED' || event?.processingStatus === 'IGNORED';
    },
    createEvent: async (input) => {
      const existing = events.get(input.providerEventId);
      if (existing) return { event: existing, duplicate: true };
      const now = new Date();
      const event: IPaymentEvent = {
        paymentId: input.paymentId ? new Types.ObjectId(input.paymentId) : null,
        provider: 'SSLCOMMERZ',
        eventType: input.eventType,
        providerEventId: input.providerEventId,
        signatureValid: input.signatureValid,
        payload: input.payload,
        processingStatus: 'RECEIVED',
        result: null,
        error: null,
        receivedAt: now,
        processedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      events.set(input.providerEventId, event);
      return { event, duplicate: false };
    },
    updateEvent: async (id, update) => {
      const event = events.get(id);
      if (event) Object.assign(event, update, { processedAt: new Date() });
    },
    applyGatewayOutcome: async (input) => {
      outcomes.push(input);
      const payment = payments.find((item) => String(item._id) === input.paymentId);
      if (payment) {
        payment.status = input.status;
        if (input.status === 'PAID') payment.paidAt = new Date();
      }
    },
    getLatestPaymentSummary: async () => null,
    recordCodCollection: async () => {
      throw new Error('COD collection is not part of this test.');
    },
  };

  const gatewayCalls = { create: 0, validate: 0, query: 0 };
  const validTransaction = (
    overrides: Partial<GatewayTransaction> = {},
  ): GatewayTransaction => ({
    status: 'VALID',
    transactionId: payments[0]?.transactionId ?? 'missing',
    amountPoisha: parcel.deliveryFeePoisha,
    currency: 'BDT',
    validationId: 'validation-1',
    bankTransactionId: 'bank-1',
    cardType: 'VISA',
    cardBrand: 'VISA',
    riskLevel: '0',
    ...overrides,
  });
  const gateway: PaymentGateway = {
    createSession: async () => {
      gatewayCalls.create += 1;
      return { gatewayPageUrl: 'https://sandbox.sslcommerz.com/pay', sessionKey: 'session-1' };
    },
    validateTransaction: async () => {
      gatewayCalls.validate += 1;
      return validTransaction();
    },
    querySession: async () => {
      gatewayCalls.query += 1;
      return validTransaction();
    },
  };

  return {
    store,
    payments,
    events,
    outcomes,
    gateway,
    gatewayCalls,
    validTransaction,
    setParcel: (next: PaymentParcelRecord) => {
      latestParcel = next;
    },
  };
};

describe('prepaid payment service', () => {
  it('creates a server-priced attempt before returning the hosted gateway URL', async () => {
    const world = makeWorld();
    const key = randomUUID();
    const result = await initiatePrepaidPayment({
      parcelId,
      customer,
      idempotencyKey: key,
      store: world.store,
      gateway: world.gateway,
    });

    assert.equal(result.status, 'PENDING');
    assert.equal(result.amountPoisha, parcel.deliveryFeePoisha);
    assert.equal(result.gatewayUrl, 'https://sandbox.sslcommerz.com/pay');
    assert.equal(world.payments.length, 1);
    assert.equal(world.gatewayCalls.create, 1);

    const replay = await initiatePrepaidPayment({
      parcelId,
      customer,
      idempotencyKey: key,
      store: world.store,
      gateway: world.gateway,
    });
    assert.equal(replay.paymentId, result.paymentId);
    assert.equal(world.gatewayCalls.create, 1);
  });

  it('permits a new attempt after session creation failed', async () => {
    const world = makeWorld();
    let failFirst = true;
    const gateway: PaymentGateway = {
      ...world.gateway,
      createSession: async () => {
        if (failFirst) {
          failFirst = false;
          throw new GatewayRequestError('Gateway unavailable.');
        }
        return { gatewayPageUrl: 'https://sandbox.sslcommerz.com/pay', sessionKey: 'session-2' };
      },
    };

    await assert.rejects(
      initiatePrepaidPayment({
        parcelId,
        customer,
        idempotencyKey: randomUUID(),
        store: world.store,
        gateway,
      }),
      (error: unknown) => error instanceof AppError && error.statusCode === 502,
    );
    const retry = await initiatePrepaidPayment({
      parcelId,
      customer,
      idempotencyKey: randomUUID(),
      store: world.store,
      gateway,
    });
    assert.equal(retry.attemptNo, 2);
    assert.deepEqual(world.payments.map((payment) => payment.status), ['FAILED', 'PENDING']);
  });

  it('does not disclose payment status to another customer', async () => {
    const world = makeWorld();
    const payment = makePayment();
    world.payments.push(payment);
    const stranger = { ...customer, id: new Types.ObjectId().toString() };

    await assert.rejects(
      getPaymentStatus({
        paymentId: String(payment._id),
        user: stranger,
        store: world.store,
      }),
      (error: unknown) => error instanceof AppError && error.statusCode === 404,
    );
  });
});

describe('SSLCommerz callback processing', () => {
  const makeStartedPayment = async () => {
    const world = makeWorld();
    const initiated = await initiatePrepaidPayment({
      parcelId,
      customer,
      idempotencyKey: randomUUID(),
      store: world.store,
      gateway: world.gateway,
    });
    const payment = world.payments[0];
    assert.ok(payment);
    return { world, payment, initiated };
  };

  it('confirms only a validated transaction matching identity, amount and currency', async () => {
    const { world, payment } = await makeStartedPayment();
    const result = await handleGatewayCallback({
      eventType: 'SUCCESS_RETURN',
      payload: { status: 'VALID', tran_id: payment.transactionId, val_id: 'validation-1' },
      store: world.store,
      gateway: world.gateway,
    });

    assert.equal(result.parcelId, parcelId);
    assert.equal(world.outcomes[0]?.status, 'PAID');
    assert.equal(world.outcomes[0]?.verified, true);
    assert.equal(world.gatewayCalls.validate, 1);
    assert.equal([...world.events.values()][0]?.signatureValid, true);
  });

  it('ignores a callback when the official validation response is not valid', async () => {
    const { world, payment } = await makeStartedPayment();
    const gateway: PaymentGateway = {
      ...world.gateway,
      validateTransaction: async () =>
        world.validTransaction({ status: 'FAILED', validationId: 'validation-1' }),
    };

    await handleGatewayCallback({
      eventType: 'SUCCESS_RETURN',
      payload: { status: 'VALID', tran_id: payment.transactionId, val_id: 'validation-1' },
      store: world.store,
      gateway,
    });

    assert.equal(world.outcomes.length, 0);
    const event = [...world.events.values()][0];
    assert.equal(event?.signatureValid, false);
    assert.equal(event?.processingStatus, 'IGNORED');
  });

  it('rejects amount or currency mismatch after validation', async () => {
    const { world, payment } = await makeStartedPayment();
    const gateway: PaymentGateway = {
      ...world.gateway,
      validateTransaction: async () =>
        world.validTransaction({ amountPoisha: parcel.deliveryFeePoisha - 1 }),
    };

    await handleGatewayCallback({
      eventType: 'SUCCESS_RETURN',
      payload: { status: 'VALID', tran_id: payment.transactionId, val_id: 'validation-1' },
      store: world.store,
      gateway,
    });
    assert.equal(world.outcomes[0]?.status, 'FAILED');
    assert.equal(world.outcomes[0]?.failureReason?.includes('amount or currency'), true);
  });

  it('records failed and cancelled gateway outcomes separately', async () => {
    for (const [eventType, expected] of [
      ['FAIL_RETURN', 'FAILED'],
      ['CANCEL_RETURN', 'CANCELLED'],
    ] as const) {
      const { world, payment } = await makeStartedPayment();
      const gateway: PaymentGateway = {
        ...world.gateway,
        querySession: async () =>
          world.validTransaction({
            status: 'FAILED',
            transactionId: payment.transactionId ?? '',
            validationId: null,
          }),
      };
      await handleGatewayCallback({
        eventType,
        payload: { status: expected, tran_id: payment.transactionId },
        store: world.store,
        gateway,
      });
      assert.equal(world.outcomes[0]?.status, expected);
    }
  });

  it('processes the same callback only once', async () => {
    const { world, payment } = await makeStartedPayment();
    const payload = {
      status: 'VALID',
      tran_id: payment.transactionId,
      val_id: 'validation-1',
    };
    const input = {
      eventType: 'SUCCESS_RETURN' as const,
      payload,
      store: world.store,
      gateway: world.gateway,
    };
    await handleGatewayCallback(input);
    await handleGatewayCallback(input);

    assert.equal(world.outcomes.length, 1);
    assert.equal(world.gatewayCalls.validate, 1);
    assert.equal(world.events.size, 1);
  });
});

describe('COD collection eligibility', () => {
  const eligible = {
    parcelDestinationBranchId: 'branch-1',
    operatorBranchId: 'branch-1',
    parcelStatus: 'OUT_FOR_DELIVERY',
    paymentMethod: 'COD',
    paymentStatus: 'UNPAID',
    amountDuePoisha: 12_500,
    amountCollectedPoisha: 12_500,
  };

  it('accepts the exact amount and permits overpayment/change', () => {
    assert.doesNotThrow(() => validateCodCollectionEligibility(eligible));
    assert.doesNotThrow(() =>
      validateCodCollectionEligibility({ ...eligible, amountCollectedPoisha: 13_000 }),
    );
  });

  it('rejects insufficient amounts, duplicate collection and another branch', () => {
    assert.throws(
      () =>
        validateCodCollectionEligibility({ ...eligible, amountCollectedPoisha: 12_499 }),
      (error: unknown) => error instanceof AppError && error.code === 'COD_AMOUNT_SHORT',
    );
    assert.throws(
      () => validateCodCollectionEligibility({ ...eligible, paymentStatus: 'PAID' }),
      (error: unknown) => error instanceof AppError && error.code === 'PAYMENT_ALREADY_COMPLETED',
    );
    assert.throws(
      () => validateCodCollectionEligibility({ ...eligible, operatorBranchId: 'branch-2' }),
      (error: unknown) => error instanceof AppError && error.statusCode === 404,
    );
  });

  it('only accepts COD collection while the parcel is out for delivery', () => {
    assert.throws(
      () => validateCodCollectionEligibility({ ...eligible, parcelStatus: 'DELIVERED' }),
      (error: unknown) => error instanceof AppError && error.code === 'INVALID_STATE_TRANSITION',
    );
    assert.throws(
      () => validateCodCollectionEligibility({ ...eligible, paymentMethod: 'PREPAID' }),
      (error: unknown) => error instanceof AppError && error.code === 'INVALID_STATE_TRANSITION',
    );
  });
});
