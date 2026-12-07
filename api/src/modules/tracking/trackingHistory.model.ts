import mongoose, { Schema } from 'mongoose';
import {
  ACTOR_ROLES,
  DELIVERY_FAILURE_REASONS,
  PARCEL_STATUSES,
  TRACKING_EVENT_TYPES,
} from '../../constants/index.js';
import { integerValidator } from '../../utils/validation.js';
import type { ITrackingBranchSnapshot, ITrackingHistory } from './trackingHistory.interface.js';

const APPEND_ONLY_ERROR =
  'tracking history is append-only: updates and deletes are rejected at the model level.';

const branchSnapshotSchema = new Schema<ITrackingBranchSnapshot>(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    area: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    district: { type: String, required: true, trim: true, minlength: 2, maxlength: 50 },
  },
  { _id: false },
);

const trackingHistorySchema = new Schema<ITrackingHistory>(
  {
    parcelId: { type: Schema.Types.ObjectId, ref: 'Parcel', required: true },
    eventType: {
      type: String,
      required: true,
      enum: Object.values(TRACKING_EVENT_TYPES),
    },
    fromStatus: {
      type: String,
      enum: Object.values(PARCEL_STATUSES),
      default: null,
    },
    toStatus: {
      type: String,
      required: true,
      enum: Object.values(PARCEL_STATUSES),
    },
    branchId: { type: Schema.Types.ObjectId, ref: 'Branch', default: null },
    fromBranchId: { type: Schema.Types.ObjectId, ref: 'Branch', default: null },
    toBranchId: { type: Schema.Types.ObjectId, ref: 'Branch', default: null },
    branchSnapshot: { type: branchSnapshotSchema, default: null },
    locationText: { type: String, default: null, trim: true, maxlength: 200 },
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorRole: {
      type: String,
      required: true,
      enum: Object.values(ACTOR_ROLES),
    },
    failureReason: {
      type: String,
      enum: Object.values(DELIVERY_FAILURE_REASONS),
      default: null,
    },
    note: { type: String, default: null, trim: true, maxlength: 500 },
    attemptNo: {
      type: Number,
      default: null,
      min: 1,
      validate: integerValidator('attemptNo must be an integer.'),
    },
    occurredAt: { type: Date, required: true, default: () => new Date() },
    requestId: { type: String, default: null, maxlength: 100 },
  },
  {
    // Append-only rows have no updatedAt: createdAt only (§5.4).
    timestamps: { createdAt: true, updatedAt: false },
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
 * Append-only enforcement (docs/database-design.md §5.4, Q-29).
 *
 * Every mutating query/document operation is rejected before it reaches the
 * driver — verified to throw without a database connection. Legitimate writes
 * are inserts only (`create`, `insertMany`).
 *
 * Caveats documented in database-design.md §11.4:
 * - `bulkWrite` does not run middleware; services must never bulk-write
 *   history rows (write them with `create`/`insertMany` in the transaction).
 * - Optional DB-level hardening (read-only role or collection validator)
 *   remains Q-29 client decision.
 */
trackingHistorySchema.pre(
  [
    'updateOne',
    'updateMany',
    'findOneAndUpdate',
    'replaceOne',
    'findOneAndReplace',
    'deleteOne',
    'deleteMany',
    'findOneAndDelete',
  ],
  function () {
    throw new Error(APPEND_ONLY_ERROR);
  },
);

// Event/transition consistency (docs/database-design.md §5.4 "Rules").
trackingHistorySchema.pre('validate', function () {
  if (this.eventType === 'DELIVERY_FAILED' && !this.failureReason) {
    this.invalidate(
      'failureReason',
      'DELIVERY_FAILED events require failureReason.',
      this.failureReason,
    );
  }
  if (this.eventType === 'DISPATCHED' && (!this.fromBranchId || !this.toBranchId)) {
    this.invalidate(
      'fromBranchId',
      'DISPATCHED events require fromBranchId and toBranchId.',
      this.fromBranchId,
    );
  }
});

// docs/database-design.md §5.4 / §7 index plan.
trackingHistorySchema.index({ parcelId: 1, occurredAt: 1 });
trackingHistorySchema.index({ branchId: 1, occurredAt: -1 });
trackingHistorySchema.index({ actorUserId: 1, occurredAt: -1 });
trackingHistorySchema.index({ eventType: 1, occurredAt: -1 });

export const TrackingHistory = mongoose.model<ITrackingHistory>(
  'TrackingHistory',
  trackingHistorySchema,
  'tracking_histories',
);
