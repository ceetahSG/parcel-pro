import type { Types } from 'mongoose';
import { DEFAULT_CURRENCY, ERROR_CODES } from '../../constants/index.js';
import { AppError } from '../../utils/errors.js';
import { Branch } from '../branch/branch.model.js';
import type { IPricingRule } from './pricingRule.interface.js';
import { PricingRule } from './pricingRule.model.js';

/** A pricing rule plus its document id (present on hydrated documents). */
export type QuotableRule = IPricingRule & { _id: Types.ObjectId };

/**
 * Minimal branch shape the calculator needs, so tests can supply fixtures
 * without a database (docs/business-workflows.md §5.4 uses branch districts).
 */
export interface QuotableBranch {
  district: string;
  status: string;
}

/**
 * Data-access seam for the pricing service. The default implementation reads
 * MongoDB; tests inject in-memory fakes, which keeps every pricing test
 * DB-free. Controllers never pass deps — they get the defaults.
 */
export interface PricingDeps {
  findBranchById: (id: string) => Promise<QuotableBranch | null>;
  /** All `active: true` rules; the service applies the effectiveFrom check. */
  findActiveRules: () => Promise<QuotableRule[]>;
}

export interface FeeQuoteInput {
  originBranchId?: string;
  destinationBranchId?: string;
  originDistrict?: string;
  destinationDistrict?: string;
  weightGrams: number;
}

/**
 * Fee quote result — mirrors the response documented in
 * docs/api-design.md §5.1, plus the rule id so callers can record exactly
 * which rule/version produced the number.
 */
export interface FeeQuoteResult {
  origin: { district: string };
  destination: { district: string };
  weightGrams: number;
  billableWeightKg: number;
  isDhakaToDhaka: boolean;
  baseFeePoisha: number;
  extraKg: number;
  extraKgFeePoisha: number;
  extraFeePoisha: number;
  deliveryFeePoisha: number;
  currency: string;
  pricingRuleId: string;
  pricingRuleVersion: number;
}

const invalidWeight = (message: string): AppError =>
  new AppError(400, ERROR_CODES.INVALID_WEIGHT, message, [
    { field: 'weightGrams', message },
  ]);

const configurationError = (message: string): AppError =>
  new AppError(503, ERROR_CODES.CONFIGURATION_ERROR, message);

const branchUnavailable = (field: string, message: string): AppError =>
  new AppError(400, ERROR_CODES.BRANCH_UNAVAILABLE, message, [{ field, message }]);

/**
 * District comparison is case- and whitespace-insensitive so presentation
 * casing ("dhaka" vs "Dhaka") can never change the price. The value that
 * defines "Dhaka" comes from the active rule (`dhakaDistrict`), not from a
 * hardcoded literal (Q-01/Q-02 remain open for the district taxonomy).
 */
const normalizeDistrict = (district: string): string => district.trim().toLowerCase();

/**
 * Pure fee calculation (docs/business-workflows.md §5.4).
 *
 * All arithmetic is integer poisha × integer kilograms — no floating-point
 * money. `weightGrams / 1000` is only used to derive an integer billable
 * kilogram count; for integer inputs the quotient is an exact integer when
 * it divides evenly, so `Math.ceil` cannot mis-round at the kilogram
 * boundary (1000 g → 1 kg exactly).
 *
 * Throws `400 INVALID_WEIGHT` for weights that are not positive integers or
 * that exceed the rule's maximum. Never reads or writes the database.
 */
export const computeDeliveryFee = (params: {
  rule: QuotableRule;
  originDistrict: string;
  destinationDistrict: string;
  weightGrams: number;
}): FeeQuoteResult => {
  const { rule, originDistrict, destinationDistrict, weightGrams } = params;

  if (!Number.isInteger(weightGrams) || weightGrams < 1) {
    throw invalidWeight('weightGrams must be a positive integer number of grams.');
  }
  if (weightGrams > rule.maxWeightGrams) {
    throw invalidWeight(
      `weightGrams must not exceed the configured maximum of ${rule.maxWeightGrams} grams.`,
    );
  }

  // Documented formula: partial kilograms round up; at least 1 billable kg.
  const billableWeightKg = Math.max(1, Math.ceil(weightGrams / 1000));

  const isDhakaToDhaka =
    normalizeDistrict(originDistrict) === normalizeDistrict(rule.dhakaDistrict) &&
    normalizeDistrict(destinationDistrict) === normalizeDistrict(rule.dhakaDistrict);

  const baseFeePoisha = isDhakaToDhaka
    ? rule.dhakaBaseFeePoisha
    : rule.outsideBaseFeePoisha;

  // The §5.4 formula hardcodes the free allowance as `1`; the rule field
  // `freeWeightKg` generalises it (identical for the documented seed value).
  const extraKg = Math.max(0, billableWeightKg - rule.freeWeightKg);
  const extraFeePoisha = extraKg * rule.extraKgFeePoisha;
  const deliveryFeePoisha = baseFeePoisha + extraFeePoisha;

  return {
    origin: { district: originDistrict },
    destination: { district: destinationDistrict },
    weightGrams,
    billableWeightKg,
    isDhakaToDhaka,
    baseFeePoisha,
    extraKg,
    extraKgFeePoisha: rule.extraKgFeePoisha,
    extraFeePoisha,
    deliveryFeePoisha,
    currency: DEFAULT_CURRENCY,
    pricingRuleId: String(rule._id),
    pricingRuleVersion: rule.version,
  };
};

/**
 * Resolves the rule exactly as documented: the single `active` rule whose
 * `effectiveFrom <= now`. No rule, conflicting (multiple) rules or a rule
 * that is not yet effective all fail with `503 CONFIGURATION_ERROR` —
 * never a silent fallback to hardcoded prices (database-design §5.7).
 */
const loadUsableRule = async (deps: PricingDeps): Promise<QuotableRule> => {
  const rules = await deps.findActiveRules();

  if (rules.length === 0) {
    throw configurationError(
      'No active pricing rule is configured. Delivery quotes are unavailable until pricing is configured.',
    );
  }
  if (rules.length > 1) {
    throw configurationError(
      'Conflicting active pricing rules detected. Pricing must be repaired before quotes can be served.',
    );
  }

  const rule = rules[0];
  if (rule.effectiveFrom.getTime() > Date.now()) {
    throw configurationError('The active pricing rule is not yet effective.');
  }
  return rule;
};

/**
 * Resolves origin/destination districts from either input mode documented in
 * docs/api-design.md §5.1: both branch IDs (booking preview) or both
 * districts (public calculator) — never a mix. Branch mode rejects missing
 * and inactive branches with `400 BRANCH_UNAVAILABLE`.
 */
const resolveDistricts = async (
  input: FeeQuoteInput,
  deps: PricingDeps,
): Promise<{ originDistrict: string; destinationDistrict: string }> => {
  const hasBranchIds =
    input.originBranchId !== undefined || input.destinationBranchId !== undefined;
  const hasDistricts =
    input.originDistrict !== undefined || input.destinationDistrict !== undefined;

  if (hasBranchIds && hasDistricts) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      'Provide either branch IDs or districts, not both.',
    );
  }

  if (hasBranchIds) {
    if (!input.originBranchId || !input.destinationBranchId) {
      throw new AppError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        'Both originBranchId and destinationBranchId are required.',
        [
          ...(input.originBranchId
            ? []
            : [{ field: 'originBranchId', message: 'originBranchId is required.' }]),
          ...(input.destinationBranchId
            ? []
            : [{ field: 'destinationBranchId', message: 'destinationBranchId is required.' }]),
        ],
      );
    }

    const [origin, destination] = await Promise.all([
      deps.findBranchById(input.originBranchId),
      deps.findBranchById(input.destinationBranchId),
    ]);

    if (!origin) {
      throw branchUnavailable('originBranchId', 'Origin branch not found.');
    }
    if (!destination) {
      throw branchUnavailable('destinationBranchId', 'Destination branch not found.');
    }
    if (origin.status !== 'ACTIVE') {
      throw branchUnavailable('originBranchId', 'Origin branch is not active.');
    }
    if (destination.status !== 'ACTIVE') {
      throw branchUnavailable('destinationBranchId', 'Destination branch is not active.');
    }

    return { originDistrict: origin.district, destinationDistrict: destination.district };
  }

  if (hasDistricts) {
    if (!input.originDistrict || !input.destinationDistrict) {
      throw new AppError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        'Both originDistrict and destinationDistrict are required.',
      );
    }
    return { originDistrict: input.originDistrict, destinationDistrict: input.destinationDistrict };
  }

  throw new AppError(
    400,
    ERROR_CODES.VALIDATION_ERROR,
    'Provide origin and destination as branch IDs or as districts.',
    [{ field: 'originBranchId', message: 'Origin and destination are required.' }],
  );
};

/**
 * Public fee quote (docs/business-workflows.md §5.4, api-design §5.1).
 *
 * Read-only: never creates a parcel, payment or history row. Order of
 * checks follows the documented booking sequence — weight sanity first
 * (cheap, before any I/O), then the pricing rule (systemic 503), then
 * branches (400), then the fee calculation (weight-vs-max 400).
 */
export const quoteFee = async (
  input: FeeQuoteInput,
  deps: PricingDeps = {
    findBranchById: (id) => Branch.findById(id),
    findActiveRules: () => PricingRule.find({ active: true }),
  },
): Promise<FeeQuoteResult> => {
  if (!Number.isInteger(input.weightGrams) || input.weightGrams < 1) {
    throw invalidWeight('weightGrams must be a positive integer number of grams.');
  }

  const rule = await loadUsableRule(deps);
  const { originDistrict, destinationDistrict } = await resolveDistricts(input, deps);

  return computeDeliveryFee({ rule, originDistrict, destinationDistrict, weightGrams: input.weightGrams });
};

export const pricingService = {
  quoteFee,
  computeDeliveryFee,
};
