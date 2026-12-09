import mongoose, { Types } from 'mongoose';
import {
  PAYMENT_KINDS,
  PAYMENT_STATUSES,
  PARCEL_PAYMENT_STATUSES,
  PARCEL_STATUSES,
  type PaymentKind,
} from '../../constants/index.js';
import { AppError } from '../../utils/errors.js';
import type { IPayment, IPaymentEvent, IPaymentGateway } from './payment.interface.js';
import { Payment } from './payment.model.js';
import { PaymentEvent } from './paymentEvent.model.js';
import { Parcel } from '../parcel/parcel.model.js';
import { Branch } from '../branch/branch.model.js';

export interface PaymentParcelRecord {
  id: string;
  customerId: string;
  trackingId: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  deliveryFeePoisha: number;
  totalDuePoisha: number;
  weightGrams: number;
  sender: {
    name: string;
    phone: string;
    addressLine: string;
    area: string;
    district: string;
    division: string;
  };
  destinationBranchId: string;
}

export type PaymentRecord = IPayment & {
  _id: Types.ObjectId;
};

export interface NewPaymentEvent {
  paymentId: string | null;
  eventType: IPaymentEvent['eventType'];
  providerEventId: string;
  signatureValid: boolean;
  payload: Record<string, unknown>;
}

export interface GatewayOutcomeInput {
  paymentId: string;
  status: 'PAID' | 'FAILED' | 'CANCELLED' | 'PENDING';
  verified: boolean;
  gatewayStatus: string;
  validationId?: string | null;
  bankTransactionId?: string | null;
  cardType?: string | null;
  cardBrand?: string | null;
  riskLevel?: string | null;
  amountPoisha?: number;
  currency?: string;
  failureReason?: string | null;
}

export interface PaymentStore {
  getCustomerParcel(parcelId: string, customerId: string): Promise<PaymentParcelRecord | null>;
  getPaymentById(paymentId: string): Promise<PaymentRecord | null>;
  getPaymentByTransactionId(transactionId: string): Promise<PaymentRecord | null>;
  getPaymentByIdempotencyKey(key: string): Promise<PaymentRecord | null>;
  getLatestPayment(parcelId: string, kind: PaymentKind): Promise<PaymentRecord | null>;
  createAttempt(input: {
    parcel: PaymentParcelRecord;
    customerId: string;
    idempotencyKey: string;
    now: Date;
  }): Promise<PaymentRecord>;
  setGatewaySession(
    paymentId: string,
    session: { gatewayPageUrl: string; sessionKey: string },
  ): Promise<PaymentRecord | null>;
  failInitiation(paymentId: string, reason: string, now: Date): Promise<void>;
  isEventFinalized(providerEventId: string): Promise<boolean>;
  createEvent(input: NewPaymentEvent): Promise<{ event: IPaymentEvent; duplicate: boolean }>;
  updateEvent(
    providerEventId: string,
    update: Pick<IPaymentEvent, 'processingStatus' | 'result' | 'error'>,
  ): Promise<void>;
  applyGatewayOutcome(input: GatewayOutcomeInput, now: Date): Promise<void>;
  getLatestPaymentSummary(parcelId: string, customerId: string): Promise<PaymentSummary | null>;
  recordCodCollection(input: {
    parcelId: string;
    branchId: string;
    operatorId: string;
    collectedAmountPoisha: number;
    now: Date;
  }): Promise<{ paymentId: string; amountDuePoisha: number; amountCollectedPoisha: number }>;
}

export interface PaymentSummary {
  id: string;
  status: string;
  amountPoisha: number;
  amountDuePoisha: number;
  currency: string;
  attemptNo: number;
  initiatedAt: Date | null;
  paidAt: Date | null;
  failedAt: Date | null;
  cancelledAt: Date | null;
  failureReason: string | null;
}

export const validateCodCollectionEligibility = (input: {
  parcelDestinationBranchId: string;
  operatorBranchId: string;
  parcelStatus: string;
  paymentMethod: string;
  paymentStatus: string;
  amountDuePoisha: number;
  amountCollectedPoisha: number;
}): void => {
  if (input.parcelDestinationBranchId !== input.operatorBranchId) {
    throw new AppError(404, 'NOT_FOUND', 'Parcel not found.');
  }
  if (input.parcelStatus !== PARCEL_STATUSES.OUT_FOR_DELIVERY || input.paymentMethod !== PAYMENT_KINDS.COD) {
    throw new AppError(
      409,
      'INVALID_STATE_TRANSITION',
      'COD can only be collected for a COD parcel out for delivery.',
    );
  }
  if (input.paymentStatus === PARCEL_PAYMENT_STATUSES.PAID) {
    throw new AppError(
      409,
      'PAYMENT_ALREADY_COMPLETED',
      'COD has already been collected for this parcel.',
    );
  }
  if (!Number.isSafeInteger(input.amountCollectedPoisha) || input.amountCollectedPoisha < 0) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Collected amount must be a non-negative integer.');
  }
  if (input.amountCollectedPoisha < input.amountDuePoisha) {
    throw new AppError(
      400,
      'COD_AMOUNT_SHORT',
      'Collected amount must be at least the exact amount due.',
    );
  }
};

const objectId = (id: string): Types.ObjectId => new Types.ObjectId(id);

const toPaymentParcel = (doc: {
  _id: unknown;
  customerId: unknown;
  trackingId: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  deliveryFeePoisha: number;
  totalDuePoisha: number;
  weightGrams: number;
  sender: PaymentParcelRecord['sender'];
  destinationBranchId: unknown;
}): PaymentParcelRecord => ({
  id: String(doc._id),
  customerId: String(doc.customerId),
  trackingId: doc.trackingId,
  status: doc.status,
  paymentMethod: doc.paymentMethod,
  paymentStatus: doc.paymentStatus,
  deliveryFeePoisha: doc.deliveryFeePoisha,
  totalDuePoisha: doc.totalDuePoisha,
  weightGrams: doc.weightGrams,
  sender: doc.sender,
  destinationBranchId: String(doc.destinationBranchId),
});

const mongoPaymentStore: PaymentStore = {
  getCustomerParcel: async (parcelId, customerId) => {
    if (!mongoose.isValidObjectId(parcelId) || !mongoose.isValidObjectId(customerId)) return null;
    const doc = await Parcel.findOne({ _id: parcelId, customerId }).lean();
    return doc ? toPaymentParcel(doc as Parameters<typeof toPaymentParcel>[0]) : null;
  },

  getPaymentById: async (paymentId) => {
    if (!mongoose.isValidObjectId(paymentId)) return null;
    return (await Payment.findById(paymentId).lean()) as PaymentRecord | null;
  },

  getPaymentByTransactionId: async (transactionId) =>
    (await Payment.findOne({
      transactionId,
      kind: PAYMENT_KINDS.PREPAID,
    }).lean()) as PaymentRecord | null,

  getPaymentByIdempotencyKey: async (key) =>
    (await Payment.findOne({ idempotencyKey: key }).lean()) as PaymentRecord | null,

  getLatestPayment: async (parcelId, kind) =>
    (await Payment.findOne({ parcelId, kind })
      .sort({ attemptNo: -1, createdAt: -1 })
      .lean()) as PaymentRecord | null,

  createAttempt: async ({ parcel, customerId, idempotencyKey, now }) => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const previous = await Payment.findOne({
        parcelId: parcel.id,
        kind: PAYMENT_KINDS.PREPAID,
      })
        .sort({ attemptNo: -1 })
        .select('attemptNo')
        .lean();
      const _id = new Types.ObjectId();
      const payment = new Payment({
        _id,
        parcelId: objectId(parcel.id),
        customerId: objectId(customerId),
        transactionId: `PP${_id.toHexString()}`,
        kind: PAYMENT_KINDS.PREPAID,
        method: 'SSLCOMMERZ',
        status: PAYMENT_STATUSES.INITIATED,
        amountPoisha: parcel.deliveryFeePoisha,
        amountDuePoisha: parcel.deliveryFeePoisha,
        amountCollectedPoisha: null,
        currency: 'BDT',
        gateway: { name: 'SSLCOMMERZ' },
        gatewayPageUrl: null,
        idempotencyKey,
        attemptNo: (previous?.attemptNo ?? 0) + 1,
        initiatedAt: now,
        paidAt: null,
        failedAt: null,
        cancelledAt: null,
        failureReason: null,
        branchId: null,
        collectedByUserId: null,
        collectedAt: null,
        refund: null,
      });
      try {
        return (await payment.save()).toObject() as PaymentRecord;
      } catch (error) {
        const duplicate = typeof error === 'object' && error !== null && 'code' in error;
        if (!duplicate || (error as { code?: number }).code !== 11000 || attempt === 2) throw error;
      }
    }
    throw new Error('Could not allocate a unique payment attempt number.');
  },

  setGatewaySession: async (paymentId, sessionDetails) => {
    const updated = await Payment.findOneAndUpdate(
      { _id: paymentId, status: PAYMENT_STATUSES.INITIATED },
      {
        $set: {
          status: PAYMENT_STATUSES.PENDING,
          gatewayPageUrl: sessionDetails.gatewayPageUrl,
          'gateway.sessionKey': sessionDetails.sessionKey,
        },
      },
      { new: true, runValidators: true },
    ).lean();
    if (!updated) return (await Payment.findById(paymentId).lean()) as PaymentRecord | null;

    await Parcel.updateOne(
      {
        _id: updated.parcelId,
        paymentMethod: PAYMENT_KINDS.PREPAID,
        paymentStatus: {
          $nin: [
            PARCEL_PAYMENT_STATUSES.PAID,
            PARCEL_PAYMENT_STATUSES.REFUND_PENDING,
            PARCEL_PAYMENT_STATUSES.REFUNDED,
          ],
        },
        status: { $ne: PARCEL_STATUSES.CANCELLED },
      },
      { $set: { paymentStatus: PARCEL_PAYMENT_STATUSES.PENDING } },
    );
    return updated as PaymentRecord;
  },

  failInitiation: async (paymentId, reason, now) => {
    await Payment.updateOne(
      { _id: paymentId, status: PAYMENT_STATUSES.INITIATED },
      {
        $set: {
          status: PAYMENT_STATUSES.FAILED,
          failedAt: now,
          failureReason: reason,
        },
      },
    );
  },

  createEvent: async (input) => {
    try {
      const [created] = await PaymentEvent.create([
        {
          paymentId: input.paymentId ? objectId(input.paymentId) : null,
          provider: 'SSLCOMMERZ',
          eventType: input.eventType,
          providerEventId: input.providerEventId,
          signatureValid: input.signatureValid,
          payload: input.payload,
          processingStatus: 'RECEIVED',
          result: null,
          error: null,
          receivedAt: new Date(),
          processedAt: null,
        },
      ]);
      return { event: created.toObject() as IPaymentEvent, duplicate: false };
    } catch (error) {
      if (typeof error !== 'object' || error === null || !('code' in error)) throw error;
      if ((error as { code?: number }).code !== 11000) throw error;
      const existing = await PaymentEvent.findOne({
        providerEventId: input.providerEventId,
      }).lean();
      if (!existing) throw error;
      return { event: existing as IPaymentEvent, duplicate: true };
    }
  },

  isEventFinalized: async (providerEventId) =>
    Boolean(
      await PaymentEvent.exists({
        providerEventId,
        processingStatus: { $in: ['PROCESSED', 'IGNORED'] },
      }),
    ),

  updateEvent: async (providerEventId, update) => {
    await PaymentEvent.updateOne(
      { providerEventId },
      {
        $set: {
          ...update,
          processedAt: new Date(),
        },
      },
    );
  },

  applyGatewayOutcome: async (input, now) => {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const payment = await Payment.findById(input.paymentId).session(session);
        if (!payment || payment.kind !== PAYMENT_KINDS.PREPAID) return;
        if (
          payment.status === PAYMENT_STATUSES.PAID ||
          payment.status === PAYMENT_STATUSES.REFUND_PENDING ||
          payment.status === PAYMENT_STATUSES.REFUNDED
        ) {
          return;
        }

        const gateway: Partial<IPaymentGateway> = {
          ...(payment.gateway ?? {}),
          name: 'SSLCOMMERZ',
          gatewayStatus: input.gatewayStatus,
          ...(input.verified && input.validationId ? { validationId: input.validationId } : {}),
          ...(input.verified && input.bankTransactionId
            ? { bankTransactionId: input.bankTransactionId }
            : {}),
          ...(input.verified && input.cardType ? { cardType: input.cardType } : {}),
          ...(input.verified && input.cardBrand ? { cardBrand: input.cardBrand } : {}),
          ...(input.verified && input.riskLevel ? { riskLevel: input.riskLevel } : {}),
          ...(input.verified && input.amountPoisha !== undefined
            ? { gatewayAmount: input.amountPoisha }
            : {}),
          ...(input.verified && input.currency ? { gatewayCurrency: input.currency } : {}),
        };

        if (!input.verified) return;
        if (input.status === PAYMENT_STATUSES.PENDING) {
          await Payment.updateOne(
            { _id: payment._id, status: { $nin: [PAYMENT_STATUSES.PAID, PAYMENT_STATUSES.REFUND_PENDING] } },
            { $set: { gateway } },
            { session },
          );
          return;
        }

        if (input.status === PAYMENT_STATUSES.FAILED || input.status === PAYMENT_STATUSES.CANCELLED) {
          const terminalAt =
            input.status === PAYMENT_STATUSES.CANCELLED
              ? { cancelledAt: now }
              : { failedAt: now };
          await Payment.updateOne(
            {
              _id: payment._id,
              status: {
                $nin: [
                  PAYMENT_STATUSES.PAID,
                  PAYMENT_STATUSES.REFUND_PENDING,
                  PAYMENT_STATUSES.REFUNDED,
                ],
              },
            },
            {
              $set: {
                status: input.status,
                ...terminalAt,
                failureReason: input.failureReason ?? null,
                gateway,
              },
            },
            { session },
          );
          const activeAttempt = await Payment.exists({
            parcelId: payment.parcelId,
            kind: PAYMENT_KINDS.PREPAID,
            _id: { $ne: payment._id },
            status: { $in: [PAYMENT_STATUSES.INITIATED, PAYMENT_STATUSES.PENDING] },
          }).session(session);
          if (!activeAttempt) {
            await Parcel.updateOne(
              {
                _id: payment.parcelId,
                paymentStatus: PARCEL_PAYMENT_STATUSES.PENDING,
              },
              { $set: { paymentStatus: PARCEL_PAYMENT_STATUSES.UNPAID } },
              { session },
            );
          }
          return;
        }

        const parcel = await Parcel.findById(payment.parcelId).session(session);
        if (!parcel) return;
        const anotherPaidPayment = await Payment.exists({
          parcelId: payment.parcelId,
          kind: PAYMENT_KINDS.PREPAID,
          status: PAYMENT_STATUSES.PAID,
          _id: { $ne: payment._id },
        }).session(session);
        const isParcelCancelled =
          parcel.status === PARCEL_STATUSES.CANCELLED ||
          parcel.paymentStatus === PARCEL_PAYMENT_STATUSES.REFUND_PENDING ||
          parcel.paymentStatus === PARCEL_PAYMENT_STATUSES.REFUNDED;

        if (isParcelCancelled || anotherPaidPayment) {
          const reason = isParcelCancelled
            ? 'Payment confirmed after parcel cancellation.'
            : 'Additional successful payment requires refund review.';
          await Payment.updateOne(
            { _id: payment._id },
            {
              $set: {
                status: PAYMENT_STATUSES.REFUND_PENDING,
                paidAt: now,
                gateway,
                refund: {
                  status: PAYMENT_STATUSES.REFUND_PENDING,
                  amountPoisha: payment.amountDuePoisha,
                  processedByUserId: null,
                  processedAt: null,
                  note: reason,
                },
              },
            },
            { session },
          );
          if (isParcelCancelled) {
            await Parcel.updateOne(
              { _id: parcel._id, status: PARCEL_STATUSES.CANCELLED },
              { $set: { paymentStatus: PARCEL_PAYMENT_STATUSES.REFUND_PENDING } },
              { session },
            );
          }
          return;
        }

        const updated = await Payment.updateOne(
          { _id: payment._id },
          {
            $set: {
              status: PAYMENT_STATUSES.PAID,
              paidAt: now,
              failureReason: null,
              gateway,
            },
          },
          { session },
        );
        if (updated.modifiedCount !== 1) return;

        const parcelUpdated = await Parcel.updateOne(
          {
            _id: parcel._id,
            status: { $ne: PARCEL_STATUSES.CANCELLED },
            paymentStatus: {
              $nin: [
                PARCEL_PAYMENT_STATUSES.PAID,
                PARCEL_PAYMENT_STATUSES.REFUND_PENDING,
                PARCEL_PAYMENT_STATUSES.REFUNDED,
              ],
            },
          },
          { $set: { paymentStatus: PARCEL_PAYMENT_STATUSES.PAID } },
          { session },
        );
        if (parcelUpdated.modifiedCount !== 1) {
          throw new Error('Payment and parcel state changed concurrently.');
        }
      });
    } finally {
      await session.endSession();
    }
  },

  getLatestPaymentSummary: async (parcelId, customerId) => {
    const doc = await Payment.findOne({
      parcelId,
      customerId,
      kind: PAYMENT_KINDS.PREPAID,
    })
      .sort({ attemptNo: -1, createdAt: -1 })
      .lean();
    if (!doc) return null;
    return {
      id: String(doc._id),
      status: doc.status,
      amountPoisha: doc.amountPoisha,
      amountDuePoisha: doc.amountDuePoisha,
      currency: doc.currency,
      attemptNo: doc.attemptNo,
      initiatedAt: doc.initiatedAt,
      paidAt: doc.paidAt,
      failedAt: doc.failedAt,
      cancelledAt: doc.cancelledAt,
      failureReason: doc.failureReason,
    };
  },

  recordCodCollection: async ({ parcelId, branchId, operatorId, collectedAmountPoisha, now }) => {
    if (!mongoose.isValidObjectId(parcelId) || !mongoose.isValidObjectId(branchId)) {
      throw new AppError(404, 'NOT_FOUND', 'Parcel not found.');
    }
    const session = await mongoose.startSession();
    try {
      let result: {
        paymentId: string;
        amountDuePoisha: number;
        amountCollectedPoisha: number;
      } | null = null;
      await session.withTransaction(async () => {
        const branch = await Branch.findOne({ _id: branchId, status: 'ACTIVE' })
          .select('_id')
          .session(session)
          .lean();
        if (!branch) throw new AppError(403, 'BRANCH_UNAVAILABLE', 'Assigned branch is not active.');
        const parcel = await Parcel.findOne({
          _id: parcelId,
          destinationBranchId: branchId,
        })
          .session(session)
          .lean();
        if (!parcel) throw new AppError(404, 'NOT_FOUND', 'Parcel not found.');
        validateCodCollectionEligibility({
          parcelDestinationBranchId: String(parcel.destinationBranchId),
          operatorBranchId: branchId,
          parcelStatus: parcel.status,
          paymentMethod: parcel.paymentMethod,
          paymentStatus: parcel.paymentStatus,
          amountDuePoisha: parcel.totalDuePoisha,
          amountCollectedPoisha: collectedAmountPoisha,
        });

        const payment = new Payment({
          parcelId: parcel._id,
          customerId: parcel.customerId,
          transactionId: null,
          kind: PAYMENT_KINDS.COD,
          method: 'CASH',
          status: PAYMENT_STATUSES.PAID,
          amountPoisha: parcel.totalDuePoisha,
          amountDuePoisha: parcel.totalDuePoisha,
          amountCollectedPoisha: collectedAmountPoisha,
          currency: 'BDT',
          gateway: null,
          gatewayPageUrl: null,
          idempotencyKey: null,
          attemptNo: 1,
          initiatedAt: null,
          paidAt: now,
          failedAt: null,
          cancelledAt: null,
          failureReason: null,
          branchId,
          collectedByUserId: objectId(operatorId),
          collectedAt: now,
          refund: null,
        });
        await payment.save({ session });

        const updated = await Parcel.updateOne(
          {
            _id: parcel._id,
            status: PARCEL_STATUSES.OUT_FOR_DELIVERY,
            paymentMethod: PAYMENT_KINDS.COD,
            paymentStatus: { $ne: PARCEL_PAYMENT_STATUSES.PAID },
          },
          { $set: { paymentStatus: PARCEL_PAYMENT_STATUSES.PAID } },
          { session },
        );
        if (updated.modifiedCount !== 1) {
          throw new AppError(409, 'CONFLICT', 'This parcel was updated by another request.');
        }
        result = {
          paymentId: String(payment._id),
          amountDuePoisha: parcel.totalDuePoisha,
          amountCollectedPoisha: collectedAmountPoisha,
        };
      });
      if (!result) throw new Error('COD collection transaction did not return a result.');
      return result;
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: number }).code === 11000
      ) {
        throw new AppError(
          409,
          'PAYMENT_ALREADY_COMPLETED',
          'COD has already been collected for this parcel.',
        );
      }
      throw error;
    } finally {
      await session.endSession();
    }
  },
};

let activeStore: PaymentStore = mongoPaymentStore;

export const getPaymentStore = (): PaymentStore => activeStore;

export const setPaymentStoreForTesting = (store: PaymentStore | null): void => {
  activeStore = store ?? mongoPaymentStore;
};
