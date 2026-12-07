import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'node:test';
import mongoose, { Types, type HydratedDocument } from 'mongoose';
import { Branch } from '../src/modules/branch/branch.model.ts';
import { PaymentEvent } from '../src/modules/payment/paymentEvent.model.ts';
import { Payment } from '../src/modules/payment/payment.model.ts';
import type { IPayment, IPaymentEvent } from '../src/modules/payment/payment.interface.ts';
import { Parcel } from '../src/modules/parcel/parcel.model.ts';
import type { IParcel } from '../src/modules/parcel/parcel.interface.ts';
import { PricingRule } from '../src/modules/pricing/pricingRule.model.ts';
import type { IPricingRule } from '../src/modules/pricing/pricingRule.interface.ts';
import { TrackingHistory } from '../src/modules/tracking/trackingHistory.model.ts';
import type { ITrackingHistory } from '../src/modules/tracking/trackingHistory.interface.ts';

const oid = () => new Types.ObjectId();

const party = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  name: 'Rahim Uddin',
  phone: '01712345678',
  addressLine: 'House 12, Road 5, Dhanmondi',
  area: 'Dhanmondi',
  district: 'Dhaka',
  division: 'Dhaka',
  ...overrides,
});

const validParcelInput = (): Partial<IParcel> => ({
  trackingId: 'BEC-7K2M-9QX4-TP3N',
  customerId: oid(),
  clientRequestId: randomUUID(),
  clientRequestHash: '5f70bf18a086007016e948b04aed3b82103a36bea41755b6cddfaf10ace3c6ef',
  originBranchId: oid(),
  destinationBranchId: oid(),
  currentBranchId: null,
  status: 'BOOKED',
  paymentMethod: 'PREPAID',
  paymentStatus: 'UNPAID',
  sender: party() as never,
  receiver: party({ name: 'Karim Mia', phone: '+8801812345678', area: 'Savar' }) as never,
  category: null,
  description: 'Books and household items',
  weightGrams: 1500,
  declaredValuePoisha: null,
  billableWeightKg: 1,
  pricing: {
    ruleId: oid(),
    ruleVersion: 1,
    originDistrict: 'Dhaka',
    destinationDistrict: 'Dhaka',
    isDhakaToDhaka: true,
    baseFeePoisha: 6000,
    extraKgFeePoisha: 2000,
    extraKg: 1,
    deliveryFeePoisha: 8000,
    currency: 'BDT',
  },
  deliveryFeePoisha: 8000,
  codProductAmountPoisha: 0,
  totalDuePoisha: 8000,
  deliveryAttempts: 0,
  version: 0,
});

const buildParcel = (overrides: Record<string, unknown> = {}): HydratedDocument<IParcel> =>
  new Parcel({ ...validParcelInput(), ...overrides } as unknown as Partial<IParcel>);

const validHistoryInput = (): Partial<ITrackingHistory> => ({
  parcelId: oid(),
  eventType: 'BOOKED',
  fromStatus: null,
  toStatus: 'BOOKED',
  branchId: null,
  actorUserId: oid(),
  actorRole: 'CUSTOMER',
  occurredAt: new Date(),
});

const buildHistory = (overrides: Record<string, unknown> = {}): HydratedDocument<ITrackingHistory> =>
  new TrackingHistory({ ...validHistoryInput(), ...overrides } as unknown as Partial<ITrackingHistory>);

const validPrepaidInput = (): Partial<IPayment> => ({
  parcelId: oid(),
  customerId: oid(),
  transactionId: 'tran-9f2c-771',
  kind: 'PREPAID',
  method: 'SSLCOMMERZ',
  status: 'INITIATED',
  amountPoisha: 8000,
  amountDuePoisha: 8000,
  amountCollectedPoisha: null,
  currency: 'BDT',
  gateway: { name: 'SSLCOMMERZ', bankTransactionId: 'BNK-5521' } as never,
  idempotencyKey: randomUUID(),
  attemptNo: 1,
  initiatedAt: new Date(),
});

const buildPayment = (overrides: Record<string, unknown> = {}): HydratedDocument<IPayment> =>
  new Payment({ ...validPrepaidInput(), ...overrides } as unknown as Partial<IPayment>);

/** Returns the failing path names from async doc.validate() (hooks included). */
const validationErrorPaths = async (doc: { validate: () => Promise<unknown> }): Promise<string[]> => {
  try {
    await doc.validate();
    return [];
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      return Object.keys(error.errors);
    }
    throw error;
  }
};

const expectInvalid = async (
  doc: { validate: () => Promise<unknown> },
  path: string,
): Promise<void> => {
  const paths = await validationErrorPaths(doc);
  assert.ok(
    paths.includes(path),
    `expected validation error on "${path}", got: [${paths.join(', ') || 'none'}]`,
  );
};

type SchemaIndex = [Record<string, unknown>, Record<string, unknown>?];

const findIndex = (schema: mongoose.Schema, keys: string[]): SchemaIndex | undefined =>
  (schema.indexes() as SchemaIndex[]).find(
    ([definition]) => Object.keys(definition).join(',') === keys.join(','),
  );

describe('parcel document validation', () => {
  it('accepts a valid BOOKED parcel and derives billable weight and total due', async () => {
    const doc = buildParcel();
    await doc.validate();
    // max(1, ceil(1500 / 1000)) = 2; totalDue = 8000 + 0.
    assert.equal(doc.billableWeightKg, 2);
    assert.equal(doc.totalDuePoisha, 8000);
    assert.equal(doc.status, 'BOOKED');
    assert.equal(doc.currentBranchId, null);
  });

  it('uppercases Tracking IDs and normalises Bangladeshi phones', async () => {
    const doc = buildParcel({
      trackingId: 'bec-7k2m-9qx4-tp3n',
      sender: party({ phone: '01712345678' }),
      receiver: party({ phone: '8801812345678' }),
    });
    await doc.validate();
    assert.equal(doc.trackingId, 'BEC-7K2M-9QX4-TP3N');
    assert.equal(doc.sender.phone, '+8801712345678');
    assert.equal(doc.receiver.phone, '+8801812345678');
  });

  it('rejects a malformed Tracking ID', async () => {
    await expectInvalid(buildParcel({ trackingId: 'BAD ID 123!!' }), 'trackingId');
  });

  it('rejects a non-UUID clientRequestId', async () => {
    await expectInvalid(buildParcel({ clientRequestId: 'not-a-uuid' }), 'clientRequestId');
  });

  it('rejects invalid, fractional and non-positive weights', async () => {
    await expectInvalid(buildParcel({ weightGrams: 0 }), 'weightGrams');
    await expectInvalid(buildParcel({ weightGrams: 1500.5 }), 'weightGrams');
    await expectInvalid(buildParcel({ weightGrams: -200 }), 'weightGrams');
  });

  it('rejects negative and fractional monetary values', async () => {
    await expectInvalid(buildParcel({ deliveryFeePoisha: -1 }), 'deliveryFeePoisha');
    await expectInvalid(buildParcel({ declaredValuePoisha: -500 }), 'declaredValuePoisha');
    await expectInvalid(buildParcel({ codProductAmountPoisha: 10.5 }), 'codProductAmountPoisha');
  });

  it('rejects missing required references', async () => {
    await expectInvalid(buildParcel({ customerId: undefined }), 'customerId');
    await expectInvalid(buildParcel({ originBranchId: undefined }), 'originBranchId');
    await expectInvalid(buildParcel({ destinationBranchId: undefined }), 'destinationBranchId');
    await expectInvalid(buildParcel({ pricing: undefined }), 'pricing');
  });

  it('rejects statuses outside the documented enums', async () => {
    await expectInvalid(buildParcel({ status: 'SHIPPED' }), 'status');
    await expectInvalid(buildParcel({ paymentStatus: 'SETTLED' }), 'paymentStatus');
    await expectInvalid(buildParcel({ paymentMethod: 'BANK_TRANSFER' }), 'paymentMethod');
    await expectInvalid(buildParcel({ lastFailureReason: 'LOST' }), 'lastFailureReason');
  });

  it('enforces the PREPAID rule that the COD amount is zero', async () => {
    await expectInvalid(buildParcel({ codProductAmountPoisha: 500 }), 'codProductAmountPoisha');
  });

  it('requires the documented timestamps on terminal/failure statuses', async () => {
    await expectInvalid(buildParcel({ status: 'CANCELLED' }), 'cancelledAt');
    await expectInvalid(buildParcel({ status: 'DELIVERED' }), 'deliveredAt');
    await expectInvalid(buildParcel({ status: 'DELIVERY_FAILED' }), 'lastFailureReason');
  });

  it('accepts terminal statuses when their timestamps are present', async () => {
    const cancelled = buildParcel({
      status: 'CANCELLED',
      cancelledAt: new Date(),
      cancelledByUserId: oid(),
      cancellationReason: 'Customer changed their mind',
    });
    await cancelled.validate();

    const delivered = buildParcel({
      status: 'DELIVERED',
      deliveredAt: new Date(),
      currentBranchId: undefined,
    });
    // DELIVERED must sit at the destination branch.
    delivered.currentBranchId = delivered.destinationBranchId;
    await delivered.validate();
  });

  it('enforces the documented currentBranchId semantics', async () => {
    // BOOKED must not carry a branch.
    await expectInvalid(
      buildParcel({ currentBranchId: new Types.ObjectId() }),
      'currentBranchId',
    );
    // RECEIVED_AT_ORIGIN must equal the origin branch.
    await expectInvalid(
      buildParcel({ status: 'RECEIVED_AT_ORIGIN', currentBranchId: null }),
      'currentBranchId',
    );
    const atOrigin = buildParcel({ status: 'RECEIVED_AT_ORIGIN' });
    atOrigin.currentBranchId = atOrigin.originBranchId;
    await atOrigin.validate();
    await expectInvalid(
      buildParcel({ status: 'OUT_FOR_DELIVERY', currentBranchId: new Types.ObjectId() }),
      'currentBranchId',
    );
    // IN_TRANSIT must be null again.
    await expectInvalid(
      buildParcel({ status: 'IN_TRANSIT', currentBranchId: new Types.ObjectId() }),
      'currentBranchId',
    );
  });

  it('enforces description and party field limits', async () => {
    await expectInvalid(buildParcel({ description: 'x'.repeat(501) }), 'description');
    await expectInvalid(buildParcel({ description: '' }), 'description');
    await expectInvalid(
      buildParcel({ sender: party({ phone: '12345' }) }),
      'sender.phone',
    );
  });

  it('marks Tracking ID and payment method immutable at the schema level', () => {
    const immutable = (path: string): boolean =>
      (Parcel.schema.path(path) as unknown as { options: { immutable?: boolean } }).options
        .immutable === true;
    assert.equal(immutable('trackingId'), true);
    assert.equal(immutable('paymentMethod'), true);
    assert.equal(immutable('customerId'), true);
  });
});

describe('parcel index plan', () => {
  it('declares a unique Tracking ID index (concurrency-safe duplication guard)', () => {
    const index = findIndex(Parcel.schema, ['trackingId']);
    assert.ok(index, 'trackingId index missing');
    assert.equal(index[1]?.unique, true);
  });

  it('declares a unique booking-idempotency index on (customerId, clientRequestId)', () => {
    const index = findIndex(Parcel.schema, ['customerId', 'clientRequestId']);
    assert.ok(index, '(customerId, clientRequestId) index missing');
    assert.equal(index[1]?.unique, true);
  });

  it('declares the documented dashboard/list indexes', () => {
    assert.ok(findIndex(Parcel.schema, ['customerId', 'createdAt']));
    assert.ok(findIndex(Parcel.schema, ['originBranchId', 'status', 'createdAt']));
    assert.ok(findIndex(Parcel.schema, ['destinationBranchId', 'status', 'createdAt']));
    assert.ok(findIndex(Parcel.schema, ['currentBranchId', 'status', 'createdAt']));
    assert.ok(findIndex(Parcel.schema, ['status', 'createdAt']));
    assert.ok(findIndex(Parcel.schema, ['paymentMethod', 'paymentStatus']));
    assert.ok(findIndex(Parcel.schema, ['createdAt']));
  });

  it('does NOT make branch names, addresses or contact fields globally unique', () => {
    const businessFields = ['name', 'addressLine', 'district', 'area', 'phone'];
    const wronglyUnique = (Branch.schema.indexes() as SchemaIndex[]).filter(
      ([definition, options]) =>
        options?.unique === true &&
        Object.keys(definition).some((key) => businessFields.includes(key)),
    );
    assert.deepEqual(wronglyUnique, [], 'branch business fields must stay non-unique');
    // branchCode remains the only business-unique branch field.
    const codeIndex = findIndex(Branch.schema, ['branchCode']);
    assert.equal(codeIndex?.[1]?.unique, true);
  });
});

describe('tracking history', () => {
  it('accepts a valid append-only BOOKED event', async () => {
    const doc = buildHistory();
    await doc.validate();
    assert.equal(doc.eventType, 'BOOKED');
    assert.ok(doc.occurredAt instanceof Date);
  });

  it('requires failureReason on DELIVERY_FAILED events', async () => {
    await expectInvalid(
      buildHistory({ eventType: 'DELIVERY_FAILED', failureReason: null }),
      'failureReason',
    );
    const ok = buildHistory({
      eventType: 'DELIVERY_FAILED',
      failureReason: 'RECIPIENT_UNAVAILABLE',
      toStatus: 'DELIVERY_FAILED',
      attemptNo: 1,
    });
    await ok.validate();
  });

  it('requires fromBranchId and toBranchId on DISPATCHED events', async () => {
    await expectInvalid(buildHistory({ eventType: 'DISPATCHED' }), 'fromBranchId');
    const ok = buildHistory({
      eventType: 'DISPATCHED',
      fromBranchId: oid(),
      toBranchId: oid(),
      fromStatus: 'RECEIVED_AT_ORIGIN',
      toStatus: 'IN_TRANSIT',
    });
    await ok.validate();
  });

  it('rejects statuses and actor roles outside the documented enums', async () => {
    await expectInvalid(buildHistory({ toStatus: 'SHIPPED' }), 'toStatus');
    await expectInvalid(buildHistory({ actorRole: 'GHOST' }), 'actorRole');
    await expectInvalid(buildHistory({ eventType: 'TELEPORTED' }), 'eventType');
  });

  it('rejects every update and delete operation at the model level', async () => {
    await assert.rejects(
      TrackingHistory.updateOne({}, { $set: { note: 'tampered' } }),
      /append-only/,
    );
    await assert.rejects(
      TrackingHistory.updateMany({}, { $set: { note: 'tampered' } }),
      /append-only/,
    );
    await assert.rejects(
      TrackingHistory.findOneAndUpdate({}, { note: 'tampered' }),
      /append-only/,
    );
    await assert.rejects(TrackingHistory.deleteOne({}), /append-only/);
    await assert.rejects(TrackingHistory.deleteMany({}), /append-only/);
    await assert.rejects(TrackingHistory.findOneAndDelete({}), /append-only/);
  });

  it('rejects document-level updates and deletes too', async () => {
    const doc = buildHistory();
    await assert.rejects(doc.updateOne({ $set: { note: 'tampered' } }), /append-only/);
    await assert.rejects(doc.deleteOne(), /append-only/);
  });

  it('disables updatedAt (append-only rows carry createdAt only)', () => {
    const timestamps = TrackingHistory.schema.options.timestamps as
      | { updatedAt?: boolean | string }
      | undefined;
    assert.ok(timestamps, 'timestamps option missing');
    assert.equal(timestamps.updatedAt, false);
  });
});

describe('payment validation', () => {
  it('accepts a valid prepaid attempt and a valid COD collection', async () => {
    const prepaid = buildPayment();
    await prepaid.validate();
    assert.equal(prepaid.kind, 'PREPAID');
    assert.equal(prepaid.method, 'SSLCOMMERZ');

    const cod = buildPayment({
      transactionId: null,
      gateway: null,
      kind: 'COD',
      method: 'CASH',
      status: 'PAID',
      amountPoisha: 13000,
      amountDuePoisha: 13000,
      amountCollectedPoisha: 15000,
      branchId: oid(),
      collectedByUserId: oid(),
      collectedAt: new Date(),
      paidAt: new Date(),
      idempotencyKey: null,
    });
    await cod.validate();
    assert.equal(cod.amountCollectedPoisha, 15000);
  });

  it('keeps transactionId a string, never an ObjectId', () => {
    const path = Payment.schema.path('transactionId');
    assert.equal(path.instance, 'String');
  });

  it('rejects invalid payment documents', async () => {
    // COD: collected amount must cover the amount due.
    await expectInvalid(
      buildPayment({
        kind: 'COD',
        method: 'CASH',
        status: 'PAID',
        amountDuePoisha: 13000,
        amountCollectedPoisha: 10000,
        branchId: oid(),
        collectedByUserId: oid(),
        collectedAt: new Date(),
        paidAt: new Date(),
        transactionId: null,
        gateway: null,
      }),
      'amountCollectedPoisha',
    );
    // COD: collector fields are mandatory.
    await expectInvalid(
      buildPayment({
        kind: 'COD',
        method: 'CASH',
        amountCollectedPoisha: 13000,
        transactionId: null,
        gateway: null,
        collectedByUserId: undefined,
      }),
      'collectedByUserId',
    );
    // COD must not carry gateway data.
    await expectInvalid(
      buildPayment({
        kind: 'COD',
        method: 'CASH',
        amountCollectedPoisha: 13000,
        branchId: oid(),
        collectedByUserId: oid(),
        collectedAt: new Date(),
      }),
      'transactionId',
    );
    // PREPAID must use the SSLCommerz channel and carry gateway data.
    await expectInvalid(buildPayment({ method: 'CASH' }), 'method');
    await expectInvalid(buildPayment({ transactionId: null }), 'transactionId');
    await expectInvalid(buildPayment({ gateway: null }), 'gateway');
    // PREPAID must not record cash collection.
    await expectInvalid(buildPayment({ amountCollectedPoisha: 100 }), 'amountCollectedPoisha');
    // PAID requires paidAt; refunds require a refund status.
    await expectInvalid(buildPayment({ status: 'PAID' }), 'paidAt');
    await expectInvalid(
      buildPayment({
        status: 'PAID',
        paidAt: new Date(),
        refund: { status: 'REFUNDED', amountPoisha: 8000 },
      }),
      'status',
    );
    // Enum and money sanity.
    await expectInvalid(buildPayment({ status: 'SETTLED' }), 'status');
    await expectInvalid(buildPayment({ amountPoisha: -1 }), 'amountPoisha');
    await expectInvalid(buildPayment({ attemptNo: 0 }), 'attemptNo');
    await expectInvalid(buildPayment({ currency: 'USD' }), 'currency');
  });
});

describe('payment uniqueness constraints', () => {
  it('allows only one successful payment per (parcelId, kind)', () => {
    const index = findIndex(Payment.schema, ['parcelId', 'kind']);
    assert.ok(index, '(parcelId, kind) index missing');
    assert.equal(index[1]?.unique, true);
    const filter = index[1]?.partialFilterExpression as { status?: { $in?: string[] } };
    assert.deepEqual(filter?.status?.$in, ['PAID', 'REFUND_PENDING', 'REFUNDED']);
  });

  it('makes gateway, idempotency and validation identifiers unique when present', () => {
    const transaction = findIndex(Payment.schema, ['transactionId']);
    assert.ok(transaction);
    assert.equal(transaction[1]?.unique, true);
    assert.deepEqual(transaction[1]?.partialFilterExpression, {
      transactionId: { $type: 'string' },
    });

    const idempotency = findIndex(Payment.schema, ['idempotencyKey']);
    assert.ok(idempotency);
    assert.equal(idempotency[1]?.unique, true);

    const validation = findIndex(Payment.schema, ['gateway.validationId']);
    assert.ok(validation);
    assert.equal(validation[1]?.unique, true);
  });

  it('declares the payment history and reporting indexes', () => {
    assert.ok(findIndex(Payment.schema, ['parcelId', 'createdAt']));
    assert.ok(findIndex(Payment.schema, ['customerId', 'createdAt']));
    assert.ok(findIndex(Payment.schema, ['status', 'createdAt']));
    assert.ok(findIndex(Payment.schema, ['kind', 'status', 'paidAt']));
    assert.ok(findIndex(Payment.schema, ['branchId', 'kind', 'status', 'paidAt']));
  });
});

describe('payment event log', () => {
  const validEventInput = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    paymentId: oid(),
    provider: 'SSLCOMMERZ',
    eventType: 'IPN',
    providerEventId: `evt-${randomUUID()}`,
    signatureValid: true,
    payload: { status: 'VALID', tran_id: 'tran-1' },
    processingStatus: 'RECEIVED',
    receivedAt: new Date(),
    ...overrides,
  });

  const buildEvent = (overrides: Record<string, unknown> = {}): HydratedDocument<IPaymentEvent> =>
    new PaymentEvent({
      ...validEventInput(),
      ...overrides,
    } as unknown as Partial<IPaymentEvent>);

  it('accepts a valid gateway event', async () => {
    const doc = buildEvent();
    await doc.validate();
    assert.equal(doc.processingStatus, 'RECEIVED');
  });

  it('rejects provider and event types outside the documented enums', async () => {
    await expectInvalid(buildEvent({ provider: 'PAYPAL' }), 'provider');
    await expectInvalid(buildEvent({ eventType: 'REFUNDED' }), 'eventType');
  });

  it('declares a unique providerEventId index (replay defence)', () => {
    const index = findIndex(PaymentEvent.schema, ['providerEventId']);
    assert.ok(index, 'providerEventId index missing');
    assert.equal(index[1]?.unique, true);
    assert.ok(findIndex(PaymentEvent.schema, ['paymentId', 'receivedAt']));
    assert.ok(findIndex(PaymentEvent.schema, ['processingStatus', 'receivedAt']));
  });

  it('rejects updates that touch immutable event data', async () => {
    await assert.rejects(
      PaymentEvent.updateOne({}, { $set: { payload: { forged: true } } }),
      /immutable/,
    );
    await assert.rejects(
      PaymentEvent.updateOne({}, { $set: { signatureValid: false } }),
      /immutable/,
    );
    await assert.rejects(
      PaymentEvent.updateOne({}, { $unset: { result: '' } }),
      /immutable/,
    );
    await assert.rejects(PaymentEvent.deleteMany({}), /append-only/);
  });

  it('allows the guarded processing-status update to reach execution', async () => {
    // If the guard rejected this update we would see the guard's error;
    // reaching the (disconnected) driver proves only the allow-list passed.
    mongoose.set('bufferTimeoutMS', 100);
    await assert.rejects(
      PaymentEvent.updateOne({ _id: oid() }, { $set: { processingStatus: 'PROCESSED' } }),
      /buffering timed out/i,
    );
  });
});

describe('pricing rule validation', () => {
  const validRuleInput = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    version: 1,
    dhakaBaseFeePoisha: 6000,
    outsideBaseFeePoisha: 12000,
    extraKgFeePoisha: 2000,
    freeWeightKg: 1,
    // Fixture value only — the real cap is Q-04, still open.
    maxWeightGrams: 30000,
    dhakaDistrict: 'Dhaka',
    effectiveFrom: new Date(),
    active: true,
    createdByUserId: null,
    ...overrides,
  });

  const buildRule = (overrides: Record<string, unknown> = {}): HydratedDocument<IPricingRule> =>
    new PricingRule({
      ...validRuleInput(),
      ...overrides,
    } as unknown as Partial<IPricingRule>);

  it('accepts a valid rule', async () => {
    const doc = buildRule();
    await doc.validate();
    assert.equal(doc.dhakaDistrict, 'Dhaka');
  });

  it('rejects invalid versions, fees and weights', async () => {
    await expectInvalid(buildRule({ version: 0 }), 'version');
    await expectInvalid(buildRule({ version: 1.5 }), 'version');
    await expectInvalid(buildRule({ dhakaBaseFeePoisha: -1 }), 'dhakaBaseFeePoisha');
    await expectInvalid(buildRule({ extraKgFeePoisha: 20.5 }), 'extraKgFeePoisha');
    await expectInvalid(buildRule({ freeWeightKg: -1 }), 'freeWeightKg');
    await expectInvalid(buildRule({ maxWeightGrams: 0 }), 'maxWeightGrams');
    await expectInvalid(buildRule({ effectiveFrom: undefined }), 'effectiveFrom');
    await expectInvalid(buildRule({ active: undefined }), 'active');
  });

  it('declares unique version and single-active-rule indexes', () => {
    const version = findIndex(PricingRule.schema, ['version']);
    assert.ok(version);
    assert.equal(version[1]?.unique, true);

    const active = findIndex(PricingRule.schema, ['active']);
    assert.ok(active);
    assert.equal(active[1]?.unique, true);
    assert.deepEqual(active[1]?.partialFilterExpression, { active: true });

    assert.ok(findIndex(PricingRule.schema, ['effectiveFrom']));
  });
});
