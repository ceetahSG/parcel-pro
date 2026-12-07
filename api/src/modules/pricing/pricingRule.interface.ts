import type { Types } from 'mongoose';

/**
 * Versioned pricing configuration (docs/database-design.md §5.7).
 *
 * Pricing is configuration, never logic embedded in the Parcel model: the
 * fee calculator reads the single active rule and snapshots every value it
 * used onto the parcel at booking time.
 *
 * Field values shown as "seed" in the docs (6000/12000/2000/1) are NOT
 * created here — seeding a rule requires client approval of Q-01/Q-02/Q-04
 * (Dhaka definition, district pricing, max weight). The model only enforces
 * shape and range so no business value is invented.
 */
export interface IPricingRule {
  /** Monotonically increasing version; unique. */
  version: number;
  /** Base fee within Dhaka, integer poisha (seed documented as 6000). */
  dhakaBaseFeePoisha: number;
  /** Base fee outside Dhaka, integer poisha (seed documented as 12000). */
  outsideBaseFeePoisha: number;
  /** Fee per extra kg beyond freeWeightKg, integer poisha (seed 2000). */
  extraKgFeePoisha: number;
  /** Free weight allowance in whole kg (seed 1). */
  freeWeightKg: number;
  /** Maximum accepted parcel weight in grams; value TBD pending Q-04. */
  maxWeightGrams: number;
  /** District name that defines "Dhaka" for pricing (default "Dhaka"). */
  dhakaDistrict: string;
  /** When this rule may start being used. */
  effectiveFrom: Date;
  /** Only one rule may be active at a time (partial unique index). */
  active: boolean;
  /** Null for seed-created rules. */
  createdByUserId: Types.ObjectId | null;
  createdAt: Date;
}
