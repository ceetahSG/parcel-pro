import mongoose, { Schema } from 'mongoose';
import {
  DELIVERY_FAILURE_REASONS,
  PARCEL_PAYMENT_STATUSES,
  PARCEL_STATUSES,
  PAYMENT_KINDS,
} from '../../constants/index.js';
import { integerValidator, normalizeBdPhone } from '../../utils/validation.js';
import type { IParcel, IParcelParty } from './parcel.interface.js';

const BD_E164_PHONE_REGEX = /^\+8801[3-9]\d{8}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Permissive by design: the exact Tracking ID format is Q-25 (open). Only the
// documented properties are enforced — uppercase, server-generated, no spaces.
export const TRACKING_ID_REGEX = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;

/**
 * Normalises valid Bangladeshi numbers to `+8801XXXXXXXXX`; leaves anything
 * else trimmed so the path-level `match` produces a clear validation error
 * instead of a setter crash (docs/database-design.md §8.3).
 */
const setPhone = (value: unknown): string => {
  const raw = String(value);
  try {
    return normalizeBdPhone(raw);
  } catch {
    return raw.trim();
  }
};

const partySchema = new Schema<IParcelParty>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
      set: setPhone,
      match: [
        BD_E164_PHONE_REGEX,
        'Phone must be a valid Bangladeshi mobile number normalised to +8801XXXXXXXXX.',
      ],
    },
    addressLine: {
      type: String,
      required: true,
      trim: true,
      minlength: 5,
      maxlength: 300,
    },
    area: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    district: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 50,
    },
    division: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 50,
    },
  },
  { _id: false },
);

const pricingSnapshotSchema = new Schema(
  {
    ruleId: { type: Schema.Types.ObjectId, ref: 'PricingRule', required: true },
    ruleVersion: {
      type: Number,
      required: true,
      min: 1,
      validate: integerValidator('pricing.ruleVersion must be an integer.'),
    },
    originDistrict: { type: String, required: true, trim: true, minlength: 2, maxlength: 50 },
    destinationDistrict: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 50,
    },
    isDhakaToDhaka: { type: Boolean, required: true },
    baseFeePoisha: {
      type: Number,
      required: true,
      min: 0,
      validate: integerValidator('pricing.baseFeePoisha must be an integer number of poisha.'),
    },
    extraKgFeePoisha: {
      type: Number,
      required: true,
      min: 0,
      validate: integerValidator('pricing.extraKgFeePoisha must be an integer number of poisha.'),
    },
    extraKg: {
      type: Number,
      required: true,
      min: 0,
      validate: integerValidator('pricing.extraKg must be an integer.'),
    },
    deliveryFeePoisha: {
      type: Number,
      required: true,
      min: 0,
      validate: integerValidator('pricing.deliveryFeePoisha must be an integer number of poisha.'),
    },
    currency: { type: String, required: true, enum: ['BDT'], default: 'BDT' },
  },
  { _id: false },
);

const parcelSchema = new Schema<IParcel>(
  {
    trackingId: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      minlength: 6,
      maxlength: 64,
      match: [
        TRACKING_ID_REGEX,
        'Tracking ID must be uppercase alphanumeric groups separated by hyphens.',
      ],
      immutable: true,
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    clientRequestId: {
      type: String,
      required: true,
      trim: true,
      match: [UUID_REGEX, 'clientRequestId must be a UUID (Idempotency-Key header).'],
      immutable: true,
    },
    // SHA-256 of the validated request body; detects same-key/different-
    // payload replays (api-design §8.1). Never leaves the server.
    clientRequestHash: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
    },
    originBranchId: {
      type: Schema.Types.ObjectId,
      ref: 'Branch',
      required: true,
      immutable: true,
    },
    destinationBranchId: {
      type: Schema.Types.ObjectId,
      ref: 'Branch',
      required: true,
      immutable: true,
    },
    currentBranchId: {
      type: Schema.Types.ObjectId,
      ref: 'Branch',
      default: null,
    },
    status: {
      type: String,
      required: true,
      enum: Object.values(PARCEL_STATUSES),
      default: 'BOOKED',
    },
    paymentMethod: {
      type: String,
      required: true,
      enum: Object.values(PAYMENT_KINDS),
      immutable: true,
    },
    paymentStatus: {
      type: String,
      required: true,
      enum: Object.values(PARCEL_PAYMENT_STATUSES),
      default: 'UNPAID',
    },
    sender: { type: partySchema, required: true },
    receiver: { type: partySchema, required: true },
    // No enum: the controlled taxonomy is Q-41 (open). Free text only.
    category: { type: String, default: null, trim: true, maxlength: 50 },
    description: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 500,
    },
    // Operator-only note; never returned by public tracking (api-design §5.2).
    deliveryInstructions: {
      type: String,
      default: null,
      trim: true,
      maxlength: 500,
    },
    weightGrams: {
      type: Number,
      required: true,
      min: 1,
      validate: integerValidator('weightGrams must be an integer number of grams.'),
    },
    // No upper cap: the cap is pricingRules.maxWeightGrams and is enforced at
    // booking time against the active rule (Q-04 value still open).
    declaredValuePoisha: {
      type: Number,
      default: null,
      min: 0,
      validate: integerValidator('declaredValuePoisha must be an integer number of poisha.'),
    },
    billableWeightKg: {
      type: Number,
      required: true,
      min: 1,
      validate: integerValidator('billableWeightKg must be an integer.'),
    },
    pricing: { type: pricingSnapshotSchema, required: true },
    deliveryFeePoisha: {
      type: Number,
      required: true,
      min: 0,
      validate: integerValidator('deliveryFeePoisha must be an integer number of poisha.'),
    },
    codProductAmountPoisha: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: integerValidator(
        'codProductAmountPoisha must be an integer number of poisha.',
      ),
    },
    totalDuePoisha: {
      type: Number,
      required: true,
      min: 0,
      validate: integerValidator('totalDuePoisha must be an integer number of poisha.'),
    },
    estimatedDeliveryDate: { type: Date, default: null },
    deliveryAttempts: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: integerValidator('deliveryAttempts must be an integer.'),
    },
    lastFailureReason: {
      type: String,
      enum: Object.values(DELIVERY_FAILURE_REASONS),
      default: null,
    },
    lastFailureAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    cancelledByUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    cancellationReason: { type: String, default: null, trim: true, maxlength: 500 },
    version: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: integerValidator('version must be an integer.'),
    },
    statusUpdatedAt: { type: Date, required: true, default: () => new Date() },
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
 * Documented derivations and cross-field invariants
 * (docs/database-design.md §5.3 "Important cross-field rules").
 * Invalid combinations are rejected — never silently corrected.
 */
parcelSchema.pre('validate', function () {
  // Derived values (documented formulas, recomputed on every validation).
  if (typeof this.weightGrams === 'number' && Number.isInteger(this.weightGrams)) {
    this.billableWeightKg = Math.max(1, Math.ceil(this.weightGrams / 1000));
  }
  if (
    typeof this.deliveryFeePoisha === 'number' &&
    Number.isInteger(this.deliveryFeePoisha) &&
    typeof this.codProductAmountPoisha === 'number' &&
    Number.isInteger(this.codProductAmountPoisha)
  ) {
    this.totalDuePoisha = this.deliveryFeePoisha + this.codProductAmountPoisha;
  }

  if (this.paymentMethod === 'PREPAID' && this.codProductAmountPoisha !== 0) {
    this.invalidate(
      'codProductAmountPoisha',
      'PREPAID parcels must have codProductAmountPoisha = 0.',
      this.codProductAmountPoisha,
    );
  }
  if (this.status === 'CANCELLED' && !this.cancelledAt) {
    this.invalidate('cancelledAt', 'CANCELLED parcels must record cancelledAt.', this.cancelledAt);
  }
  if (this.status === 'DELIVERED' && !this.deliveredAt) {
    this.invalidate('deliveredAt', 'DELIVERED parcels must record deliveredAt.', this.deliveredAt);
  }
  if (this.status === 'DELIVERY_FAILED' && !this.lastFailureReason) {
    this.invalidate(
      'lastFailureReason',
      'DELIVERY_FAILED parcels must record lastFailureReason.',
      this.lastFailureReason,
    );
  }

  // currentBranchId semantics table (docs/database-design.md §5.3).
  // CANCELLED is deliberately unconstrained: "last known branch, or null".
  const needsOrigin = this.status === 'RECEIVED_AT_ORIGIN';
  const needsDestination = [
    'RECEIVED_AT_DESTINATION',
    'OUT_FOR_DELIVERY',
    'DELIVERY_FAILED',
    'DELIVERED',
  ].includes(this.status);

  if (this.status === 'BOOKED' || this.status === 'IN_TRANSIT') {
    if (this.currentBranchId != null) {
      this.invalidate(
        'currentBranchId',
        `${this.status} parcels must have currentBranchId = null.`,
        this.currentBranchId,
      );
    }
  } else if (needsOrigin) {
    if (!this.currentBranchId || !this.currentBranchId.equals(this.originBranchId)) {
      this.invalidate(
        'currentBranchId',
        'RECEIVED_AT_ORIGIN parcels must have currentBranchId = originBranchId.',
        this.currentBranchId,
      );
    }
  } else if (needsDestination) {
    if (!this.currentBranchId || !this.currentBranchId.equals(this.destinationBranchId)) {
      this.invalidate(
        'currentBranchId',
        `${this.status} parcels must have currentBranchId = destinationBranchId.`,
        this.currentBranchId,
      );
    }
  }
});

// Index plan: docs/database-design.md §5.3 and §7. Optional indexes
// (category, receiver.phone) are intentionally not created — Q-41 taxonomy
// is unapproved and phone search carries a privacy trade-off (Q-30).
parcelSchema.index({ customerId: 1, createdAt: -1 });
parcelSchema.index({ customerId: 1, clientRequestId: 1 }, { unique: true });
parcelSchema.index({ originBranchId: 1, status: 1, createdAt: -1 });
parcelSchema.index({ destinationBranchId: 1, status: 1, createdAt: -1 });
parcelSchema.index({ currentBranchId: 1, status: 1, createdAt: -1 });
parcelSchema.index({ status: 1, createdAt: -1 });
parcelSchema.index({ paymentMethod: 1, paymentStatus: 1 });
parcelSchema.index({ createdAt: -1 });

export const Parcel = mongoose.model<IParcel>('Parcel', parcelSchema, 'parcels');
