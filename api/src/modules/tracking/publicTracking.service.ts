import { ERROR_CODES, type ParcelStatus, type TrackingEventType } from '../../constants/index.js';
import { AppError } from '../../utils/errors.js';
import { Parcel, TRACKING_ID_REGEX } from '../parcel/parcel.model.js';
import type { ParcelRecord } from '../parcel/parcel.service.js';
import { Branch } from '../branch/branch.model.js';
import { TrackingHistory } from './trackingHistory.model.js';

// ---------------------------------------------------------------------------
// Public tracking projection (docs/api-design.md §5.20)
//
// This is a dedicated allow-list projection, never a parcel document
// (security-plan §6.1). Only the fields listed in the response interfaces
// below may leave this module: no parties, phones, addresses, customer or
// actor ids, payment data, internal notes (`note`, `locationText`) or
// request ids.
// ---------------------------------------------------------------------------

/** Public-safe branch location: name/area/district only. */
export interface PublicBranchLocation {
  name: string;
  area: string;
  district: string;
}

export interface PublicTrackingEvent {
  /** 1-based position, oldest first. */
  sequence: number;
  eventType: TrackingEventType;
  status: ParcelStatus;
  /** UTC instant (ISO 8601) — clients render Asia/Dhaka. */
  occurredAt: string;
  branch: PublicBranchLocation | null;
}

export interface PublicTrackingResponse {
  trackingId: string;
  status: ParcelStatus;
  /** Booking time (UTC, ISO 8601). */
  bookedAt: string;
  estimatedDeliveryDate: string | null;
  origin: { area: string; district: string } | null;
  destination: { area: string; district: string } | null;
  /** Parcel's current branch, when it is physically at one. */
  currentBranch: PublicBranchLocation | null;
  /** Chronological movement history; empty when nothing is recorded yet. */
  history: PublicTrackingEvent[];
}

/**
 * History rows as read by the public projection — the Mongo query selects
 * exactly these fields and nothing else, so private columns (`note`,
 * `locationText`, `actorUserId`, `failureReason`, `requestId`) never enter
 * this process's memory for a public request.
 */
export interface PublicTrackingHistoryRow {
  eventType: TrackingEventType;
  toStatus: ParcelStatus;
  occurredAt: Date;
  branchSnapshot: PublicBranchLocation | null;
}

/**
 * Persistence seam (same pattern as parcel.service's BookingRepo): the
 * projection is fully testable without a database, while production uses
 * the MongoDB implementation below.
 */
export interface PublicTrackingRepo {
  findParcelByTrackingId(trackingId: string): Promise<ParcelRecord | null>;
  /** Oldest first (`occurredAt`, `_id` tiebreak) — same order as §5.4. */
  listTimelineEvents(parcelId: string): Promise<PublicTrackingHistoryRow[]>;
  findBranchLocation(branchId: string): Promise<PublicBranchLocation | null>;
}

const defaultPublicTrackingRepo: PublicTrackingRepo = {
  findParcelByTrackingId: (trackingId) => Parcel.findOne({ trackingId }).exec(),
  listTimelineEvents: async (parcelId) => {
    const events = await TrackingHistory.find({ parcelId })
      .sort({ occurredAt: 1, _id: 1 })
      .select('eventType toStatus occurredAt branchSnapshot')
      .lean()
      .exec();
    return events as unknown as PublicTrackingHistoryRow[];
  },
  findBranchLocation: async (branchId) => {
    const doc = await Branch.findById(branchId).select('name area district').lean().exec();
    if (!doc) return null;
    return { name: doc.name, area: doc.area, district: doc.district };
  },
};

/** Test-only repository override (mirrors `setBookingRepoForTesting`). */
let testRepoOverride: PublicTrackingRepo | null = null;

export const setPublicTrackingRepoForTesting = (repo: PublicTrackingRepo | null): void => {
  testRepoOverride = repo;
};

// ---------------------------------------------------------------------------
// Tracking ID normalisation
// ---------------------------------------------------------------------------

/**
 * Normalises user input to the stored Tracking ID convention: trimmed,
 * uppercase, uppercase-alphanumeric groups separated by hyphens (the
 * permissive model pattern — exact format is Q-25, open), 6–64 chars.
 * Anything else is a validation error, indistinguishable from any other
 * malformed request (security-plan §6.2: no messages beyond validation).
 */
export const normalizeTrackingId = (raw: string): string => {
  const value = raw.trim().toUpperCase();
  if (value.length < 6 || value.length > 64 || !TRACKING_ID_REGEX.test(value)) {
    throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, 'Enter a valid Tracking ID.', [
      { field: 'trackingId', message: 'Enter a valid Tracking ID.' },
    ]);
  }
  return value;
};

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

const iso = (value: Date | null | undefined): string | null =>
  value ? new Date(value).toISOString() : null;

const toPublicTracking = (
  parcel: ParcelRecord,
  origin: PublicBranchLocation | null,
  destination: PublicBranchLocation | null,
  current: PublicBranchLocation | null,
  events: PublicTrackingHistoryRow[],
): PublicTrackingResponse => ({
  trackingId: parcel.trackingId,
  status: parcel.status,
  bookedAt: new Date(parcel.createdAt).toISOString(),
  estimatedDeliveryDate: iso(parcel.estimatedDeliveryDate),
  origin: origin ? { area: origin.area, district: origin.district } : null,
  destination: destination ? { area: destination.area, district: destination.district } : null,
  currentBranch: current,
  history: events.map((event, index) => ({
    sequence: index + 1,
    eventType: event.eventType,
    status: event.toStatus,
    occurredAt: new Date(event.occurredAt).toISOString(),
    branch: event.branchSnapshot,
  })),
});

/**
 * Public lookup by Tracking ID (docs/api-design.md §5.20). Unauthenticated
 * by design — the high-entropy Tracking ID is the bearer secret
 * (security-plan §6). Unknown IDs are a plain 404 with no side channel.
 */
export const getPublicTracking = async (
  rawTrackingId: string,
  repo: PublicTrackingRepo = testRepoOverride ?? defaultPublicTrackingRepo,
): Promise<PublicTrackingResponse> => {
  const trackingId = normalizeTrackingId(rawTrackingId);
  const parcel = await repo.findParcelByTrackingId(trackingId);
  if (!parcel) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Parcel not found.');
  }

  const [origin, destination, current, events] = await Promise.all([
    repo.findBranchLocation(String(parcel.originBranchId)),
    repo.findBranchLocation(String(parcel.destinationBranchId)),
    parcel.currentBranchId
      ? repo.findBranchLocation(String(parcel.currentBranchId))
      : Promise.resolve(null),
    repo.listTimelineEvents(String(parcel._id)),
  ]);

  return toPublicTracking(parcel, origin, destination, current, events);
};

export const publicTrackingService = {
  getPublicTracking,
  normalizeTrackingId,
};
