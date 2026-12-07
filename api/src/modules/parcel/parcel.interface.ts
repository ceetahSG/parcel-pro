import type { Types } from 'mongoose';
import type {
  DeliveryFailureReason,
  ParcelPaymentStatus,
  ParcelStatus,
  PaymentKind,
} from '../../constants/index.js';

/** Embedded address/contact snapshot captured at booking. docs/database-design.md §5.3. */
export interface IParcelParty {
  name: string;
  /** Normalised to `+8801XXXXXXXXX` on write. */
  phone: string;
  addressLine: string;
  area: string;
  district: string;
  division: string;
}

/**
 * Fee snapshot stored on every parcel so historical parcels never change
 * when pricing rules are updated (docs/database-design.md §5.3, §5.7).
 */
export interface IParcelPricingSnapshot {
  ruleId: Types.ObjectId;
  ruleVersion: number;
  originDistrict: string;
  destinationDistrict: string;
  isDhakaToDhaka: boolean;
  baseFeePoisha: number;
  extraKgFeePoisha: number;
  /** Extra billable kg beyond the free allowance, integer. */
  extraKg: number;
  deliveryFeePoisha: number;
  currency: string;
}

/**
 * A booked parcel (docs/database-design.md §5.3).
 *
 * Money is integer poisha, weight is integer grams, timestamps are UTC.
 * Status transitions belong to the state machine (§6) and are enforced by
 * service code with conditional updates — not by this schema, except for the
 * documented cross-field invariants listed in the pre-validate hook.
 */
export interface IParcel {
  /** Business-unique, uppercase, server-generated (format pending Q-25). */
  trackingId: string;
  /** The booking account. */
  customerId: Types.ObjectId;
  /** Idempotency-Key (UUID) from the booking request; unique per customer. */
  clientRequestId: string;
  /**
   * SHA-256 fingerprint of the validated request body (canonical key order).
   * Stored so a repeated Idempotency-Key carrying a different payload can be
   * rejected with `409 IDEMPOTENCY_CONFLICT` (api-design §8.1). Server-side
   * only; never returned by any endpoint.
   */
  clientRequestHash: string;
  originBranchId: Types.ObjectId;
  destinationBranchId: Types.ObjectId;
  /** Physical custody branch; null at booking and while in transit. */
  currentBranchId: Types.ObjectId | null;
  status: ParcelStatus;
  /** PREPAID | COD; immutable after booking. */
  paymentMethod: PaymentKind;
  paymentStatus: ParcelPaymentStatus;
  sender: IParcelParty;
  receiver: IParcelParty;
  /** Free-text until Q-41 approves a taxonomy (no enum by design). */
  category: string | null;
  description: string;
  /**
   * Optional operator-only delivery note (database-design §2.3 retained
   * field, api-design §5.2: max 500 chars, never public).
   */
  deliveryInstructions: string | null;
  /** Customer-declared weight in whole grams (1 .. active rule maxWeightGrams). */
  weightGrams: number;
  /** Liability reference only; >= 0; cap pending Q-44. */
  declaredValuePoisha: number | null;
  /** Derived: max(1, ceil(weightGrams / 1000)). */
  billableWeightKg: number;
  pricing: IParcelPricingSnapshot;
  /** Denormalised from pricing.deliveryFeePoisha. */
  deliveryFeePoisha: number;
  /** Must be 0 for PREPAID. */
  codProductAmountPoisha: number;
  /** Derived: deliveryFeePoisha + codProductAmountPoisha. */
  totalDuePoisha: number;
  /** Null until a business SLA is defined. */
  estimatedDeliveryDate: Date | null;
  deliveryAttempts: number;
  lastFailureReason: DeliveryFailureReason | null;
  lastFailureAt: Date | null;
  deliveredAt: Date | null;
  cancelledAt: Date | null;
  /** Customer (owner) or Admin actor. */
  cancelledByUserId: Types.ObjectId | null;
  cancellationReason: string | null;
  /** Optimistic concurrency counter for non-transition edits. */
  version: number;
  /** Server-set on each status transition. */
  statusUpdatedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}
