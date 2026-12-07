import mongoose, { Schema } from 'mongoose';
import {
  PAYMENT_EVENT_PROVIDERS,
  PAYMENT_EVENT_TYPES,
  PAYMENT_PROCESSING_STATUSES,
} from '../../constants/index.js';
import type { IPaymentEvent } from './payment.interface.js';

/**
 * The only fields a guarded post-receipt update may touch (docs/database-design.md
 * §5.6): processing outcome bookkeeping. Everything else — payload, provider
 * identifiers, signature validity — is immutable once written.
 */
const MUTABLE_PATHS = new Set([
  'processingStatus',
  'result',
  'error',
  'processedAt',
  'updatedAt',
]);

const paymentEventSchema = new Schema<IPaymentEvent>(
  {
    // Null when no matching payment transaction exists (§5.6).
    paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', default: null },
    provider: { type: String, required: true, enum: Object.values(PAYMENT_EVENT_PROVIDERS) },
    eventType: { type: String, required: true, enum: Object.values(PAYMENT_EVENT_TYPES) },
    providerEventId: { type: String, required: true, unique: true, trim: true, maxlength: 200 },
    signatureValid: { type: Boolean, required: true },
    payload: { type: Schema.Types.Mixed, required: true },
    processingStatus: {
      type: String,
      required: true,
      enum: Object.values(PAYMENT_PROCESSING_STATUSES),
      default: 'RECEIVED',
    },
    result: { type: String, default: null, trim: true, maxlength: 500 },
    error: { type: String, default: null, trim: true, maxlength: 500 },
    receivedAt: { type: Date, required: true, default: () => new Date() },
    processedAt: { type: Date, default: null },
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
 * Guarded immutability (docs/database-design.md §5.6, "document the choice"):
 *
 * Choice: event rows are append-only, EXCEPT one guarded update that may set
 * `processingStatus` / `result` / `error` / `processedAt` after receipt.
 * Deletes and document-level mutations are always rejected; any update that
 * touches an immutable path (payload, providerEventId, signatureValid, …) is
 * rejected before reaching the driver. Replays are absorbed by the unique
 * `providerEventId` index instead of by updating the original row.
 */
paymentEventSchema.pre(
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
    const update =
      typeof (this as { getUpdate?: () => unknown }).getUpdate === 'function'
        ? ((this as { getUpdate: () => unknown }).getUpdate() as
            | Record<string, unknown>
            | undefined)
        : undefined;

    if (!update || typeof update !== 'object') {
      throw new Error(
        'payment_events are append-only: deletes and document-level mutations are rejected.',
      );
    }

    const reject = (path: string): never => {
      throw new Error(
        `payment_events guarded update rejected: "${path}" is immutable (only processingStatus, result, error and processedAt may change).`,
      );
    };

    for (const [key, value] of Object.entries(update)) {
      if (key.startsWith('$')) {
        if (key === '$unset') {
          reject('$unset');
        }
        if (key === '$set' || key === '$inc' || key === '$min' || key === '$max' || key === '$currentDate') {
          for (const path of Object.keys(value as Record<string, unknown>)) {
            if (!MUTABLE_PATHS.has(path)) {
              reject(path);
            }
          }
        } else {
          throw new Error(
            `payment_events guarded update rejected: operator ${key} is not permitted.`,
          );
        }
      } else if (!MUTABLE_PATHS.has(key)) {
        reject(key);
      }
    }
  },
);

// docs/database-design.md §5.6 / §7 index plan.
paymentEventSchema.index({ paymentId: 1, receivedAt: -1 });
paymentEventSchema.index({ processingStatus: 1, receivedAt: 1 });

export const PaymentEvent = mongoose.model<IPaymentEvent>(
  'PaymentEvent',
  paymentEventSchema,
  'payment_events',
);
