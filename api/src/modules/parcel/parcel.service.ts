import { createHash, randomBytes } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import {
  ACTOR_ROLES,
  ERROR_CODES,
  PAYMENT_KINDS,
  PARCEL_STATUSES,
  type ParcelStatus,
} from '../../constants/index.js';
import type { AuthUser } from '../auth/auth.types.js';
import { Branch } from '../branch/branch.model.js';
import { AppError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { pricingService, type FeeQuoteResult } from '../pricing/pricing.service.js';
import { Parcel } from './parcel.model.js';
import type { IParcel, IParcelPricingSnapshot } from './parcel.interface.js';
import { TrackingHistory } from '../tracking/trackingHistory.model.js';
import type { ITrackingHistory } from '../tracking/trackingHistory.interface.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Branch projection needed for validation and the API response. */
export interface BookableBranch {
  id: string;
  branchCode: string;
  name: string;
  area: string;
  district: string;
  status: string;
}

export interface ParcelPartyInput {
  name: string;
  phone: string;
  addressLine: string;
  area: string;
  district: string;
  division: string;
}

/** Parsed POST /api/v1/parcels body — server fields are never in this type. */
export interface CreateParcelInput {
  originBranchId: string;
  destinationBranchId: string;
  sender: ParcelPartyInput;
  receiver: ParcelPartyInput;
  weightGrams: number;
  declaredValuePoisha?: number | null;
  category?: string | null;
  description: string;
  deliveryInstructions?: string | null;
  paymentMethod: (typeof PAYMENT_KINDS)[keyof typeof PAYMENT_KINDS];
  codProductAmountPoisha?: number;
}

export interface BookingContext {
  /** Session user — the parcel's customerId is always this, never a body field. */
  user: AuthUser;
  /** Validated `Idempotency-Key` header (UUID). */
  clientRequestId: string;
  /** Request correlation id for the tracking history row. */
  requestId: string;
}

/** Stored parcel: interface fields plus the document id. */
export type ParcelRecord = IParcel & { _id: Types.ObjectId };

export type NewParcelData = Omit<IParcel, 'createdAt' | 'updatedAt'> & {
  _id: Types.ObjectId;
};
export type NewHistoryData = Omit<ITrackingHistory, 'createdAt'>;

/**
 * Persistence seam (same pattern as Stage 8's PricingDeps): the workflow is
 * fully testable without a database, while production uses the MongoDB
 * implementations below.
 */
export interface BookingRepo {
  findExistingBooking(customerId: string, clientRequestId: string): Promise<ParcelRecord | null>;
  findBranchById(branchId: string): Promise<BookableBranch | null>;
  quote(input: {
    originDistrict: string;
    destinationDistrict: string;
    weightGrams: number;
  }): Promise<FeeQuoteResult>;
  /** Creates the parcel and its BOOKED history row atomically when possible. */
  persist(parcelData: NewParcelData, historyData: NewHistoryData): Promise<ParcelRecord>;
  getOwnParcel(customerId: string, parcelId: string): Promise<ParcelRecord | null>;
  listOwnParcels(
    customerId: string,
    filters: { status?: ParcelStatus; page: number; limit: number },
  ): Promise<{ items: ParcelRecord[]; total: number }>;
  /**
   * Dashboard summary: the customer's parcels grouped by status — one
   * aggregation scoped to `customerId`, never a full collection scan.
   */
  countParcelsByStatus(
    customerId: string,
  ): Promise<Array<{ status: ParcelStatus; count: number }>>;
  /** Dashboard: the customer's most recent bookings, newest first. */
  listRecentParcels(customerId: string, limit: number): Promise<ParcelRecord[]>;
  /**
   * History rows for one parcel, oldest first. The caller must have
   * established ownership with `getOwnParcel` first — the history table has
   * no customerId of its own.
   */
  listTimelineEvents(parcelId: string): Promise<TrackingHistoryRecord[]>;
}

// ---------------------------------------------------------------------------
// Tracking ID generation (provisional format — exact format is Q-25, open)
// ---------------------------------------------------------------------------

/**
 * Provisional Tracking ID: `PP-` + 12 uppercase hex characters. Matches the
 * schema pattern (uppercase alphanumeric groups separated by hyphens,
 * 6–64 chars). The exact production format is Q-25; uniqueness is enforced
 * by the database unique index regardless of format.
 */
export const generateTrackingId = (): string =>
  `PP-${randomBytes(6).toString('hex').toUpperCase()}`;

const MAX_TRACKING_ID_ATTEMPTS = 3;

type DuplicateKeyErrorLike = {
  code?: number;
  keyValue?: Record<string, unknown>;
  index?: string;
  message?: string;
};

/** Classifies a MongoDB duplicate-key error by the constraint that fired. */
export const duplicateConflictField = (
  error: unknown,
): 'trackingId' | 'clientRequestId' | null => {
  if (typeof error !== 'object' || error === null) return null;
  const dup = error as DuplicateKeyErrorLike;
  if (dup.code !== 11000) return null;

  if (dup.keyValue && 'trackingId' in dup.keyValue) return 'trackingId';
  if (dup.keyValue && ('clientRequestId' in dup.keyValue || 'customerId' in dup.keyValue)) {
    return 'clientRequestId';
  }
  if (typeof dup.index === 'string' && dup.index.includes('clientRequestId')) {
    return 'clientRequestId';
  }
  if (dup.message?.includes('clientRequestId')) return 'clientRequestId';
  if (dup.message?.includes('trackingId')) return 'trackingId';
  return null;
};

// ---------------------------------------------------------------------------
// Idempotency payload fingerprint (api-design §8.1)
// ---------------------------------------------------------------------------

/** Recursively sorts object keys so semantically equal payloads hash equally. */
const canonicalize = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonicalize(entry)]),
    );
  }
  return value;
};

/**
 * SHA-256 of the validated request body in canonical key order. Runs after
 * Zod normalisation (phones, trimmed text), so equivalent inputs fingerprint
 * identically while a genuinely different payload is caught and rejected with
 * `409 IDEMPOTENCY_CONFLICT`.
 */
export const hashBookingRequest = (input: unknown): string =>
  createHash('sha256').update(JSON.stringify(canonicalize(input))).digest('hex');

const idempotencyConflict = (): AppError =>
  new AppError(
    409,
    ERROR_CODES.IDEMPOTENCY_CONFLICT,
    'This Idempotency-Key was already used with a different request payload.',
    [{ field: 'Idempotency-Key', message: 'Same key + different payload is not allowed.' }],
  );

// ---------------------------------------------------------------------------
// Persistence: transaction with a documented standalone fallback
// ---------------------------------------------------------------------------

/**
 * Detects "transactions are unavailable on this deployment" (standalone
 * MongoDB, error code 20 / IllegalOperation). Duplicate-key (11000) and
 * validation errors are NOT treated as unsupported — they propagate.
 */
export const isTransactionUnsupportedError = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as { code?: number; message?: string };
  if (candidate.code === 20) return true;
  const message = candidate.message ?? '';
  return (
    /Transaction numbers are only allowed|Transaction numbers are not allowed|Transactions are not supported/i.test(
      message,
    )
  );
};

const persistSequentially = async (
  parcelData: NewParcelData,
  historyData: NewHistoryData,
): Promise<ParcelRecord> => {
  // Safe alternative when transactions are unavailable (standalone MongoDB):
  // write the parcel first, then its BOOKED history. If the history insert
  // fails, compensate by removing the just-created parcel — the booking
  // never succeeded, so this rolls back our own write and no parcel can
  // exist without its initial history row. The original error is rethrown.
  const parcel = await Parcel.create(parcelData);
  try {
    await TrackingHistory.create({ ...historyData, parcelId: parcel._id });
  } catch (historyError) {
    try {
      await Parcel.deleteOne({ _id: parcel._id });
    } catch (cleanupError) {
      logger.error('booking_compensation_failed', {
        parcelId: String(parcel._id),
        message:
          cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
      });
    }
    throw historyError;
  }
  return parcel;
};

/**
 * Creates the parcel and its initial BOOKED history row in one MongoDB
 * transaction (database-design principle 8: production must be a replica
 * set). On deployments without transactions the documented sequential
 * fallback above runs instead.
 */
export const persistParcelAndHistory = async (
  parcelData: NewParcelData,
  historyData: NewHistoryData,
): Promise<ParcelRecord> => {
  const session = await mongoose.startSession();
  try {
    let created: ParcelRecord | undefined;
    try {
      await session.withTransaction(async () => {
        const [parcel] = await Parcel.create([parcelData], { session });
        await TrackingHistory.create([{ ...historyData, parcelId: parcel._id }], { session });
        created = parcel;
      });
    } catch (error) {
      if (!isTransactionUnsupportedError(error)) throw error;
      return persistSequentially(parcelData, historyData);
    }
    if (!created) {
      throw new Error('Booking transaction completed without creating a parcel.');
    }
    return created;
  } finally {
    await session.endSession();
  }
};

// ---------------------------------------------------------------------------
// Default (MongoDB) repository
// ---------------------------------------------------------------------------

const toBookableBranch = (doc: {
  _id: Types.ObjectId;
  branchCode: string;
  name: string;
  area: string;
  district: string;
  status: string;
}): BookableBranch => ({
  id: String(doc._id),
  branchCode: doc.branchCode,
  name: doc.name,
  area: doc.area,
  district: doc.district,
  status: doc.status,
});

const defaultBookingRepo: BookingRepo = {
  findExistingBooking: (customerId, clientRequestId) =>
    Parcel.findOne({ customerId, clientRequestId }).exec(),
  findBranchById: async (branchId) => {
    const doc = await Branch.findById(branchId).exec();
    return doc ? toBookableBranch(doc) : null;
  },
  quote: (input) => pricingService.quoteFee(input),
  persist: persistParcelAndHistory,
  getOwnParcel: (customerId, parcelId) =>
    Parcel.findOne({ _id: parcelId, customerId }).exec(),
  listOwnParcels: async (customerId, filters) => {
    const filter: { customerId: string; status?: ParcelStatus } = {
      customerId,
      ...(filters.status ? { status: filters.status } : {}),
    };
    const offset = (filters.page - 1) * filters.limit;
    const [items, total] = await Promise.all([
      Parcel.find(filter).sort({ createdAt: -1 }).skip(offset).limit(filters.limit).exec(),
      Parcel.countDocuments(filter).exec(),
    ]);
    // Mongoose's hydrated-doc union includes projection variants without a
    // typed `_id`; every result document has one at runtime.
    return { items: items as unknown as ParcelRecord[], total };
  },
  countParcelsByStatus: async (customerId) => {
    // One grouped pass over this customer's own documents — the
    // { customerId: 1, createdAt: -1 } index bounds the match, so other
    // tenants' parcels are never touched.
    if (!Types.ObjectId.isValid(customerId)) {
      return [];
    }
    const rows = await Parcel.aggregate<{ _id: ParcelStatus; count: number }>([
      { $match: { customerId: new Types.ObjectId(customerId) } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]).exec();
    return rows.map((row) => ({ status: row._id, count: row.count }));
  },
  listRecentParcels: async (customerId, limit) => {
    const items = await Parcel.find({ customerId }).sort({ createdAt: -1 }).limit(limit).exec();
    // Same hydrated-doc cast as listOwnParcels above.
    return items as unknown as ParcelRecord[];
  },
  listTimelineEvents: async (parcelId) => {
    // `occurredAt` is the business time of the event; `_id` is the stable
    // tiebreaker so concurrent events keep a deterministic order.
    const events = await TrackingHistory.find({ parcelId })
      .sort({ occurredAt: 1, _id: 1 })
      .select('eventType toStatus occurredAt branchSnapshot failureReason')
      .lean()
      .exec();
    return events as unknown as TrackingHistoryRecord[];
  },
};

/**
 * Test-only repository override (mirrors `setAuthForTesting`): HTTP tests run
 * the full booking workflow against an in-memory repository, keeping the
 * suite DB-free. Production never calls this.
 */
let testRepoOverride: BookingRepo | null = null;

export const setBookingRepoForTesting = (repo: BookingRepo | null): void => {
  testRepoOverride = repo;
};

// ---------------------------------------------------------------------------
// Response DTOs — only documented, customer-facing fields (no internal ids,
// no clientRequestId, no customerId echo)
// ---------------------------------------------------------------------------

const iso = (value: Date | null | undefined): string | null =>
  value ? new Date(value).toISOString() : null;

export interface BranchSummary {
  id: string;
  code: string;
  name: string;
  area: string;
  district: string;
}

const toBranchSummary = (branch: BookableBranch): BranchSummary => ({
  id: branch.id,
  code: branch.branchCode,
  name: branch.name,
  area: branch.area,
  district: branch.district,
});

export interface BookingResponse {
  id: string;
  trackingId: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  deliveryFeePoisha: number;
  codProductAmountPoisha: number;
  totalDuePoisha: number;
  originBranch: BranchSummary;
  destinationBranch: BranchSummary;
  estimatedDeliveryDate: string | null;
  createdAt: string;
}

const toBookingResponse = (
  parcel: ParcelRecord,
  origin: BookableBranch,
  destination: BookableBranch,
): BookingResponse => ({
  id: String(parcel._id),
  trackingId: parcel.trackingId,
  status: parcel.status,
  paymentMethod: parcel.paymentMethod,
  paymentStatus: parcel.paymentStatus,
  deliveryFeePoisha: parcel.deliveryFeePoisha,
  codProductAmountPoisha: parcel.codProductAmountPoisha,
  totalDuePoisha: parcel.totalDuePoisha,
  originBranch: toBranchSummary(origin),
  destinationBranch: toBranchSummary(destination),
  estimatedDeliveryDate: iso(parcel.estimatedDeliveryDate),
  createdAt: new Date(parcel.createdAt).toISOString(),
});

/**
 * Customer-safe projection of a tracking-history row. Actor identity, role,
 * request IDs, the private `locationText` and internal operational notes
 * stay on the server — the owner only gets what the documented timeline
 * shows: what happened, when, where and any customer-relevant failure
 * reason (docs/api-design.md §3.3, §5.4).
 */
export interface TrackingHistoryRecord {
  eventType: ITrackingHistory['eventType'];
  toStatus: ITrackingHistory['toStatus'];
  /** Server time when the event occurred (UTC). */
  occurredAt: Date;
  branchSnapshot: ITrackingHistory['branchSnapshot'];
  failureReason: ITrackingHistory['failureReason'];
}

export interface TrackingEventResponse {
  /** 1-based position in the timeline (oldest first). */
  sequence: number;
  eventType: string;
  /** Parcel status after this event. */
  status: string;
  /** UTC instant, ISO 8601 — clients render it in Asia/Dhaka. */
  occurredAt: string;
  /** Branch captured at event time; null for pre-drop-off events. */
  branch: { name: string; area: string; district: string } | null;
  /** Set for DELIVERY_FAILED events (customer-relevant failure reason). */
  failureReason: string | null;
}

export interface TrackingTimelineResponse {
  parcelId: string;
  trackingId: string;
  /** Current parcel status, so the header can show it without a second call. */
  status: string;
  /** Oldest first; empty when the parcel has no history rows. */
  items: TrackingEventResponse[];
}

export interface ParcelSummaryRow {
  id: string;
  trackingId: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  deliveryFeePoisha: number;
  totalDuePoisha: number;
  receiverName: string;
  originBranchId: string;
  destinationBranchId: string;
  createdAt: string;
  statusUpdatedAt: string;
}

const toParcelSummary = (parcel: ParcelRecord): ParcelSummaryRow => ({
  id: String(parcel._id),
  trackingId: parcel.trackingId,
  status: parcel.status,
  paymentMethod: parcel.paymentMethod,
  paymentStatus: parcel.paymentStatus,
  deliveryFeePoisha: parcel.deliveryFeePoisha,
  totalDuePoisha: parcel.totalDuePoisha,
  receiverName: parcel.receiver.name,
  originBranchId: String(parcel.originBranchId),
  destinationBranchId: String(parcel.destinationBranchId),
  createdAt: new Date(parcel.createdAt).toISOString(),
  statusUpdatedAt: new Date(parcel.statusUpdatedAt).toISOString(),
});

export interface ParcelDetailResponse {
  id: string;
  trackingId: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  sender: ParcelPartyInput;
  receiver: ParcelPartyInput;
  category: string | null;
  description: string;
  deliveryInstructions: string | null;
  weightGrams: number;
  billableWeightKg: number;
  declaredValuePoisha: number | null;
  pricing: Omit<IParcelPricingSnapshot, 'ruleId'> & { ruleId: string };
  deliveryFeePoisha: number;
  codProductAmountPoisha: number;
  totalDuePoisha: number;
  originBranch: BranchSummary | null;
  destinationBranch: BranchSummary | null;
  currentBranchId: string | null;
  estimatedDeliveryDate: string | null;
  deliveryAttempts: number;
  lastFailureReason: string | null;
  lastFailureAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  version: number;
  statusUpdatedAt: string;
  createdAt: string;
  updatedAt: string;
}

const toParty = (party: IParcel['sender']): ParcelPartyInput => ({
  name: party.name,
  phone: party.phone,
  addressLine: party.addressLine,
  area: party.area,
  district: party.district,
  division: party.division,
});

const toParcelDetail = (
  parcel: ParcelRecord,
  origin: BookableBranch | null,
  destination: BookableBranch | null,
): ParcelDetailResponse => ({
  id: String(parcel._id),
  trackingId: parcel.trackingId,
  status: parcel.status,
  paymentMethod: parcel.paymentMethod,
  paymentStatus: parcel.paymentStatus,
  sender: toParty(parcel.sender),
  receiver: toParty(parcel.receiver),
  category: parcel.category,
  description: parcel.description,
  deliveryInstructions: parcel.deliveryInstructions,
  weightGrams: parcel.weightGrams,
  billableWeightKg: parcel.billableWeightKg,
  declaredValuePoisha: parcel.declaredValuePoisha,
  pricing: { ...parcel.pricing, ruleId: String(parcel.pricing.ruleId) },
  deliveryFeePoisha: parcel.deliveryFeePoisha,
  codProductAmountPoisha: parcel.codProductAmountPoisha,
  totalDuePoisha: parcel.totalDuePoisha,
  originBranch: origin ? toBranchSummary(origin) : null,
  destinationBranch: destination ? toBranchSummary(destination) : null,
  currentBranchId: parcel.currentBranchId ? String(parcel.currentBranchId) : null,
  estimatedDeliveryDate: iso(parcel.estimatedDeliveryDate),
  deliveryAttempts: parcel.deliveryAttempts,
  lastFailureReason: parcel.lastFailureReason,
  lastFailureAt: iso(parcel.lastFailureAt),
  deliveredAt: iso(parcel.deliveredAt),
  cancelledAt: iso(parcel.cancelledAt),
  cancellationReason: parcel.cancellationReason,
  version: parcel.version,
  statusUpdatedAt: new Date(parcel.statusUpdatedAt).toISOString(),
  createdAt: new Date(parcel.createdAt).toISOString(),
  updatedAt: new Date(parcel.updatedAt).toISOString(),
});

// ---------------------------------------------------------------------------
// Workflow
// ---------------------------------------------------------------------------

const branchUnavailable = (field: string, message: string): AppError =>
  new AppError(400, ERROR_CODES.BRANCH_UNAVAILABLE, message, [{ field, message }]);

export interface BookingOutcome {
  response: BookingResponse;
  /** `false` when an idempotent replay returned the original parcel. */
  created: boolean;
}

/**
 * Books a parcel for the authenticated customer
 * (docs/business-workflows.md §5.2).
 *
 * Server-authoritative: customerId comes from the session, status/payment
 * status are fixed initial values, the fee is always recomputed by the
 * pricing service, and the Tracking ID is server-generated. The workflow:
 *
 * 1. Idempotency fast path — same customer + Idempotency-Key returns the
 *    original parcel without creating anything.
 * 2. Branch validation — both branches must exist and be ACTIVE.
 * 3. Fee calculation via the pricing service (branch districts → quote);
 *    weight/rule errors surface here (`INVALID_WEIGHT`, `CONFIGURATION_ERROR`).
 * 4. Build the parcel (explicit fields only — no spread of client input)
 *    plus the BOOKED history row sharing one pre-generated `_id`.
 * 5. Persist atomically; on a Tracking ID collision regenerate and retry
 *    (unique index = database-enforced uniqueness), on an idempotency
 *    collision return the concurrently created original.
 */
export const createBooking = async (
  input: CreateParcelInput,
  ctx: BookingContext,
  repo: BookingRepo = testRepoOverride ?? defaultBookingRepo,
): Promise<BookingOutcome> => {
  const { user, clientRequestId, requestId } = ctx;
  const requestHash = hashBookingRequest(input);

  // 1. Idempotent replay: never create a second parcel for the same key.
  const existing = await repo.findExistingBooking(user.id, clientRequestId);
  if (existing) {
    // Same key + different payload is a client error, not a replay (§8.1).
    if (existing.clientRequestHash !== requestHash) {
      throw idempotencyConflict();
    }
    const [existingOrigin, existingDestination] = await Promise.all([
      repo.findBranchById(String(existing.originBranchId)),
      repo.findBranchById(String(existing.destinationBranchId)),
    ]);
    if (!existingOrigin || !existingDestination) {
      throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Parcel not found.');
    }
    return { response: toBookingResponse(existing, existingOrigin, existingDestination), created: false };
  }

  // 2. Branches must exist and be ACTIVE (docs §5.1 / §5.7).
  const [origin, destination] = await Promise.all([
    repo.findBranchById(input.originBranchId),
    repo.findBranchById(input.destinationBranchId),
  ]);
  if (!origin) throw branchUnavailable('originBranchId', 'Origin branch not found.');
  if (!destination) {
    throw branchUnavailable('destinationBranchId', 'Destination branch not found.');
  }
  if (origin.status !== 'ACTIVE') {
    throw branchUnavailable('originBranchId', 'Origin branch is not active.');
  }
  if (destination.status !== 'ACTIVE') {
    throw branchUnavailable('destinationBranchId', 'Destination branch is not active.');
  }

  // 3. Server-side fee calculation — the client's price is never trusted.
  const quote = await repo.quote({
    originDistrict: origin.district,
    destinationDistrict: destination.district,
    weightGrams: input.weightGrams,
  });

  // COD/prepaid amount rules (also enforced by Zod at the route boundary).
  let codProductAmountPoisha = 0;
  if (input.paymentMethod === PAYMENT_KINDS.COD) {
    if (input.codProductAmountPoisha === undefined) {
      throw new AppError(
        400,
        ERROR_CODES.COD_AMOUNT_REQUIRED,
        'codProductAmountPoisha is required for COD bookings.',
        [
          {
            field: 'codProductAmountPoisha',
            message: 'codProductAmountPoisha is required for COD bookings (0 is allowed).',
          },
        ],
      );
    }
    if (input.codProductAmountPoisha < 0) {
      throw new AppError(
        400,
        ERROR_CODES.INVALID_AMOUNT,
        'codProductAmountPoisha must not be negative.',
        [{ field: 'codProductAmountPoisha', message: 'Must not be negative.' }],
      );
    }
    codProductAmountPoisha = input.codProductAmountPoisha;
  } else if (
    input.codProductAmountPoisha !== undefined &&
    input.codProductAmountPoisha !== 0
  ) {
    throw new AppError(
      400,
      ERROR_CODES.INVALID_AMOUNT,
      'codProductAmountPoisha must be 0 for prepaid bookings.',
      [{ field: 'codProductAmountPoisha', message: 'Must be 0 or omitted for prepaid.' }],
    );
  }

  // 4. Build both documents with one shared id (same transaction).
  const parcelId = new Types.ObjectId();
  const now = new Date();

  const parcelData: NewParcelData = {
    _id: parcelId,
    trackingId: generateTrackingId(),
    customerId: new Types.ObjectId(user.id),
    clientRequestId,
    clientRequestHash: requestHash,
    originBranchId: new Types.ObjectId(input.originBranchId),
    destinationBranchId: new Types.ObjectId(input.destinationBranchId),
    currentBranchId: null,
    status: PARCEL_STATUSES.BOOKED,
    paymentMethod: input.paymentMethod,
    paymentStatus: 'UNPAID',
    sender: input.sender,
    receiver: input.receiver,
    category: input.category ?? null,
    description: input.description,
    deliveryInstructions: input.deliveryInstructions ?? null,
    weightGrams: input.weightGrams,
    declaredValuePoisha: input.declaredValuePoisha ?? null,
    billableWeightKg: quote.billableWeightKg,
    pricing: {
      ruleId: new Types.ObjectId(quote.pricingRuleId),
      ruleVersion: quote.pricingRuleVersion,
      originDistrict: quote.origin.district,
      destinationDistrict: quote.destination.district,
      isDhakaToDhaka: quote.isDhakaToDhaka,
      baseFeePoisha: quote.baseFeePoisha,
      extraKgFeePoisha: quote.extraKgFeePoisha,
      extraKg: quote.extraKg,
      deliveryFeePoisha: quote.deliveryFeePoisha,
      currency: quote.currency,
    },
    deliveryFeePoisha: quote.deliveryFeePoisha,
    codProductAmountPoisha,
    totalDuePoisha: quote.deliveryFeePoisha + codProductAmountPoisha,
    estimatedDeliveryDate: null,
    deliveryAttempts: 0,
    lastFailureReason: null,
    lastFailureAt: null,
    deliveredAt: null,
    cancelledAt: null,
    cancelledByUserId: null,
    cancellationReason: null,
    version: 0,
    statusUpdatedAt: now,
  };

  const historyData: NewHistoryData = {
    parcelId,
    eventType: 'BOOKED',
    fromStatus: null,
    toStatus: PARCEL_STATUSES.BOOKED,
    branchId: null,
    fromBranchId: null,
    toBranchId: null,
    branchSnapshot: null,
    locationText: null,
    actorUserId: new Types.ObjectId(user.id),
    actorRole: ACTOR_ROLES.CUSTOMER,
    failureReason: null,
    note: null,
    attemptNo: null,
    occurredAt: now,
    requestId,
  };

  // 5. Persist with database-enforced Tracking ID uniqueness + idempotency.
  for (let attempt = 1; ; attempt += 1) {
    try {
      const parcel = await repo.persist(parcelData, historyData);
      return { response: toBookingResponse(parcel, origin, destination), created: true };
    } catch (error) {
      const conflict = duplicateConflictField(error);

      if (conflict === 'trackingId' && attempt < MAX_TRACKING_ID_ATTEMPTS) {
        parcelData.trackingId = generateTrackingId();
        continue;
      }
      if (conflict === 'trackingId') {
        throw new AppError(
          500,
          ERROR_CODES.INTERNAL_ERROR,
          'Could not allocate a unique Tracking ID. Please try again.',
        );
      }
      if (conflict === 'clientRequestId') {
        // Concurrent duplicate submission: return the parcel that won — but
        // only when the payloads match (§8.1); otherwise it is a conflict.
        const raced = await repo.findExistingBooking(user.id, clientRequestId);
        if (raced) {
          if (raced.clientRequestHash !== requestHash) {
            throw idempotencyConflict();
          }
          const [racedOrigin, racedDestination] = await Promise.all([
            repo.findBranchById(String(raced.originBranchId)),
            repo.findBranchById(String(raced.destinationBranchId)),
          ]);
          if (racedOrigin && racedDestination) {
            return {
              response: toBookingResponse(raced, racedOrigin, racedDestination),
              created: false,
            };
          }
        }
      }
      throw error;
    }
  }
};

export interface ListParcelsFilters {
  status?: ParcelStatus;
  page: number;
  limit: number;
}

/** Own-parcel list with pagination + status filter (docs §5.3). */
export const listOwnParcels = async (
  userId: string,
  filters: ListParcelsFilters,
  repo: BookingRepo = testRepoOverride ?? defaultBookingRepo,
): Promise<{
  items: ParcelSummaryRow[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}> => {
  const { items, total } = await repo.listOwnParcels(userId, filters);
  return {
    items: items.map(toParcelSummary),
    meta: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / filters.limit)),
    },
  };
};

/**
 * Own-parcel detail (docs §5.4). The query is scoped to the session
 * customer, so another customer's parcel is indistinguishable from a
 * missing one — `404`, never `403` (no existence leak).
 */
export const getOwnParcel = async (
  userId: string,
  parcelId: string,
  repo: BookingRepo = testRepoOverride ?? defaultBookingRepo,
): Promise<ParcelDetailResponse> => {
  const parcel = await repo.getOwnParcel(userId, parcelId);
  if (!parcel) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Parcel not found.');
  }

  const [origin, destination] = await Promise.all([
    repo.findBranchById(String(parcel.originBranchId)),
    repo.findBranchById(String(parcel.destinationBranchId)),
  ]);
  return toParcelDetail(parcel, origin, destination);
};

/**
 * Own-parcel tracking timeline (docs/api-design.md §3.3). Ownership is
 * established first — a foreign or unknown parcel id is a 404 before any
 * history row is read, so the timeline never becomes an existence oracle.
 */
export const getOwnTimeline = async (
  userId: string,
  parcelId: string,
  repo: BookingRepo = testRepoOverride ?? defaultBookingRepo,
): Promise<TrackingTimelineResponse> => {
  const parcel = await repo.getOwnParcel(userId, parcelId);
  if (!parcel) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Parcel not found.');
  }

  const events = await repo.listTimelineEvents(String(parcel._id));
  return {
    parcelId: String(parcel._id),
    trackingId: parcel.trackingId,
    status: parcel.status,
    items: events.map((event, index) => ({
      sequence: index + 1,
      eventType: event.eventType,
      status: event.toStatus,
      occurredAt: event.occurredAt.toISOString(),
      branch: event.branchSnapshot,
      failureReason: event.failureReason,
    })),
  };
};

// ---------------------------------------------------------------------------
// Customer dashboard (docs/api-design.md §5.19)
// -------------------------------------------------------------------------

/** Recent bookings shown on the dashboard — a deliberately small page. */
export const DASHBOARD_RECENT_LIMIT = 5;

/**
 * Summary-card buckets, one entry per documented parcel status. The map is
 * `Record<ParcelStatus, …>` on purpose: adding a status to the workflow
 * forces an explicit grouping decision here at compile time.
 *
 * - `pending` — awaiting their next step: booked, received at origin, and
 *   failed deliveries awaiting a retry (business-workflows T7: `retry`).
 * - `inTransit` — on the way to the receiver: moving between branches,
 *   arrived at destination, or out for delivery.
 * - `delivered` — terminal success.
 * - `excluded` (`CANCELLED`) — counted in `total` only, so a cancelled or
 *   failed parcel can never inflate a card it no longer belongs to.
 */
const DASHBOARD_BUCKET: Record<ParcelStatus, 'pending' | 'inTransit' | 'delivered' | 'excluded'> = {
  BOOKED: 'pending',
  RECEIVED_AT_ORIGIN: 'pending',
  DELIVERY_FAILED: 'pending',
  IN_TRANSIT: 'inTransit',
  RECEIVED_AT_DESTINATION: 'inTransit',
  OUT_FOR_DELIVERY: 'inTransit',
  DELIVERED: 'delivered',
  CANCELLED: 'excluded',
};

export interface CustomerDashboardSummary {
  /** Every parcel the customer booked, regardless of status. */
  total: number;
  pending: number;
  inTransit: number;
  delivered: number;
}

export interface CustomerDashboardResponse {
  summary: CustomerDashboardSummary;
  /** Newest first, capped at `DASHBOARD_RECENT_LIMIT`. */
  recent: ParcelSummaryRow[];
}

/**
 * Folds grouped status counts into the four card values. Rows for statuses
 * outside the bucket map (should not happen — the schema enum-guards them)
 * still increment `total` rather than silently vanishing.
 */
export const toDashboardSummary = (
  rows: ReadonlyArray<{ status: ParcelStatus; count: number }>,
): CustomerDashboardSummary => {
  const summary: CustomerDashboardSummary = { total: 0, pending: 0, inTransit: 0, delivered: 0 };
  for (const row of rows) {
    if (!Number.isFinite(row.count) || row.count <= 0) continue;
    summary.total += row.count;
    switch (DASHBOARD_BUCKET[row.status]) {
      case 'pending':
        summary.pending += row.count;
        break;
      case 'inTransit':
        summary.inTransit += row.count;
        break;
      case 'delivered':
        summary.delivered += row.count;
        break;
      default:
        break; // cancelled/unknown → total only
    }
  }
  return summary;
};

/**
 * Dashboard summary + recent bookings for the session customer. Both reads
 * run in parallel against the owner-scoped index; nothing outside this
 * customer's parcels is ever counted or returned.
 */
export const getCustomerDashboard = async (
  userId: string,
  repo: BookingRepo = testRepoOverride ?? defaultBookingRepo,
): Promise<CustomerDashboardResponse> => {
  const [counts, recent] = await Promise.all([
    repo.countParcelsByStatus(userId),
    repo.listRecentParcels(userId, DASHBOARD_RECENT_LIMIT),
  ]);
  return {
    summary: toDashboardSummary(counts),
    recent: recent.map(toParcelSummary),
  };
};

export const parcelService = {
  createBooking,
  listOwnParcels,
  getOwnParcel,
  getOwnTimeline,
  getCustomerDashboard,
};
