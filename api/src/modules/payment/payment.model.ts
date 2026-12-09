import mongoose, { Schema } from 'mongoose';
import {
  PAYMENT_KINDS,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
} from '../../constants/index.js';
import { integerValidator } from '../../utils/validation.js';
import type { IPayment, IPaymentGateway, IPaymentRefund } from './payment.interface.js';

const SUCCESSFUL_PAYMENT_STATUSES = [
  PAYMENT_STATUSES.PAID,
];

const gatewaySchema = new Schema<IPaymentGateway>(
  {
    // Only SSLCommerz is in scope (docs/database-design.md §5.6).
    name: { type: String, required: true, enum: ['SSLCOMMERZ'], trim: true },
    // Opaque gateway strings — never ObjectIds. Unset (not null) when absent
    // so the partial unique index only ever sees real strings.
    sessionKey: { type: String, trim: true, maxlength: 100 },
    validationId: { type: String, trim: true, maxlength: 200 },
    bankTransactionId: { type: String, trim: true, maxlength: 200 },
    cardType: { type: String, trim: true, maxlength: 50 },
    cardBrand: { type: String, trim: true, maxlength: 50 },
    riskLevel: { type: String, trim: true, maxlength: 50 },
    gatewayStatus: { type: String, trim: true, maxlength: 50 },
    gatewayAmount: {
      type: Number,
      min: 0,
      validate: integerValidator('gateway.gatewayAmount must be an integer number of poisha.'),
    },
    gatewayCurrency: { type: String, trim: true, maxlength: 10 },
  },
  { _id: false },
);

const refundSchema = new Schema<IPaymentRefund>(
  {
    status: {
      type: String,
      required: true,
      enum: [PAYMENT_STATUSES.REFUND_PENDING, PAYMENT_STATUSES.REFUNDED],
    },
    reference: { type: String, trim: true, maxlength: 200, default: null },
    amountPoisha: {
      type: Number,
      required: true,
      min: 0,
      validate: integerValidator('refund.amountPoisha must be an integer number of poisha.'),
    },
    processedByUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    processedAt: { type: Date, default: null },
    note: { type: String, trim: true, maxlength: 500, default: null },
  },
  { _id: false },
);

const paymentSchema = new Schema<IPayment>(
  {
    parcelId: { type: Schema.Types.ObjectId, ref: 'Parcel', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    transactionId: {
      // Deliberately a String, never ObjectId (docs/database-design.md §5.5).
      type: String,
      trim: true,
      maxlength: 200,
      default: null,
    },
    kind: { type: String, required: true, enum: Object.values(PAYMENT_KINDS) },
    method: { type: String, required: true, enum: Object.values(PAYMENT_METHODS) },
    status: { type: String, required: true, enum: Object.values(PAYMENT_STATUSES) },
    amountPoisha: {
      type: Number,
      required: true,
      min: 0,
      validate: integerValidator('amountPoisha must be an integer number of poisha.'),
    },
    amountDuePoisha: {
      type: Number,
      required: true,
      min: 0,
      validate: integerValidator('amountDuePoisha must be an integer number of poisha.'),
    },
    amountCollectedPoisha: {
      type: Number,
      default: null,
      min: 0,
      validate: integerValidator(
        'amountCollectedPoisha must be an integer number of poisha.',
      ),
    },
    currency: { type: String, required: true, enum: ['BDT'], default: 'BDT' },
    gateway: { type: gatewaySchema, default: null },
    gatewayPageUrl: { type: String, trim: true, maxlength: 500, default: null },
    idempotencyKey: { type: String, trim: true, maxlength: 255, default: null },
    attemptNo: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
      validate: integerValidator('attemptNo must be an integer.'),
    },
    initiatedAt: { type: Date, default: null },
    paidAt: { type: Date, default: null },
    failedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    failureReason: { type: String, default: null, trim: true, maxlength: 500 },
    branchId: { type: Schema.Types.ObjectId, ref: 'Branch', default: null },
    collectedByUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    collectedAt: { type: Date, default: null },
    refund: { type: refundSchema, default: null },
  },
  {
    timestamps: true,
    toJSON: {
      versionKey: false,
      transform: (_doc, ret) => {
        const { _id, ...rest } = ret;
        return { id: String(_id), ...rest };
      },
    },
  },
);

/**
 * Prepaid vs COD invariants (docs/database-design.md §5.5).
 * Rejected outright when violated — never silently repaired.
 */
paymentSchema.pre('validate', function () {
  if (this.kind === PAYMENT_KINDS.PREPAID) {
    if (this.method !== PAYMENT_METHODS.SSLCOMMERZ) {
      this.invalidate('method', 'PREPAID payments use method SSLCOMMERZ.', this.method);
    }
    if (!this.transactionId) {
      this.invalidate(
        'transactionId',
        'PREPAID payments require a gateway transactionId.',
        this.transactionId,
      );
    }
    if (!this.gateway) {
      this.invalidate('gateway', 'PREPAID payments require gateway details.', this.gateway);
    }
    if (this.amountCollectedPoisha != null) {
      this.invalidate(
        'amountCollectedPoisha',
        'PREPAID payments must not record cash collection.',
        this.amountCollectedPoisha,
      );
    }
    if (this.branchId) {
      this.invalidate(
        'branchId',
        'PREPAID payments must not carry COD collector fields.',
        this.branchId,
      );
    }
    if (this.collectedByUserId) {
      this.invalidate(
        'collectedByUserId',
        'PREPAID payments must not carry COD collector fields.',
        this.collectedByUserId,
      );
    }
    if (this.collectedAt) {
      this.invalidate(
        'collectedAt',
        'PREPAID payments must not carry COD collector fields.',
        this.collectedAt,
      );
    }
  } else if (this.kind === PAYMENT_KINDS.COD) {
    if (this.method !== PAYMENT_METHODS.CASH) {
      this.invalidate('method', 'COD payments use method CASH.', this.method);
    }
    if (this.amountCollectedPoisha == null) {
      this.invalidate(
        'amountCollectedPoisha',
        'COD payments require amountCollectedPoisha.',
        this.amountCollectedPoisha,
      );
    } else if (this.amountCollectedPoisha < this.amountDuePoisha) {
      this.invalidate(
        'amountCollectedPoisha',
        'COD amountCollectedPoisha must be >= amountDuePoisha.',
        this.amountCollectedPoisha,
      );
    }
    if (!this.branchId) {
      this.invalidate('branchId', 'COD payments require the collecting branchId.', this.branchId);
    }
    if (!this.collectedByUserId) {
      this.invalidate(
        'collectedByUserId',
        'COD payments require collectedByUserId.',
        this.collectedByUserId,
      );
    }
    if (!this.collectedAt) {
      this.invalidate('collectedAt', 'COD payments require collectedAt.', this.collectedAt);
    }
    if (this.transactionId) {
      this.invalidate(
        'transactionId',
        'COD payments must not carry a gateway transactionId.',
        this.transactionId,
      );
    }
    if (this.gateway) {
      this.invalidate('gateway', 'COD payments must not carry gateway data.', this.gateway);
    }
  }

  if (this.status === PAYMENT_STATUSES.PAID && !this.paidAt) {
    this.invalidate('paidAt', 'PAID payments require paidAt.', this.paidAt);
  }
  if (
    this.refund &&
    this.status !== PAYMENT_STATUSES.REFUND_PENDING &&
    this.status !== PAYMENT_STATUSES.REFUNDED
  ) {
    this.invalidate(
      'status',
      'Refund details require status REFUND_PENDING or REFUNDED.',
      this.status,
    );
  }
});

// Uniqueness and index plan: docs/database-design.md §5.5 / §7.
//
// The doc says "unique sparse" for transactionId / idempotencyKey /
// gateway.validationId. Sparse alone would still index explicit `null`s
// (every payment stores transactionId: null by default), so the second COD
// payment would collide. Partial indexes on `$type: 'string'` implement the
// same intent — "at most one non-null value" — safely with nullable fields.
paymentSchema.index(
  { parcelId: 1, kind: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: SUCCESSFUL_PAYMENT_STATUSES } },
  },
);
paymentSchema.index(
  { transactionId: 1 },
  { unique: true, partialFilterExpression: { transactionId: { $type: 'string' } } },
);
paymentSchema.index(
  { 'gateway.validationId': 1 },
  { unique: true, partialFilterExpression: { 'gateway.validationId': { $type: 'string' } } },
);
paymentSchema.index(
  { idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);
paymentSchema.index({ parcelId: 1, createdAt: -1 });
paymentSchema.index({ parcelId: 1, kind: 1, attemptNo: 1 }, { unique: true });
paymentSchema.index({ customerId: 1, createdAt: -1 });
paymentSchema.index({ status: 1, createdAt: -1 });
paymentSchema.index({ kind: 1, status: 1, paidAt: -1 });
paymentSchema.index({ branchId: 1, kind: 1, status: 1, paidAt: -1 });

export const Payment = mongoose.model<IPayment>('Payment', paymentSchema, 'payments');
