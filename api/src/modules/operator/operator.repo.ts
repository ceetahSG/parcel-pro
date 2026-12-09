import mongoose from 'mongoose';
import type { QueryFilter, UpdateQuery } from 'mongoose';
import {
  PAYMENT_KINDS,
  PAYMENT_STATUSES,
  type ActorRole,
  type DeliveryFailureReason,
  type ParcelStatus,
  type TrackingEventType,
} from '../../constants/index.js';
import { logger } from '../../utils/logger.js';
import { buildOperatorBranchFilter } from '../../middlewares/auth.js';
import { Branch } from '../branch/branch.model.js';
import type { IParcel } from '../parcel/parcel.interface.js';
import { Parcel } from '../parcel/parcel.model.js';
import { isTransactionUnsupportedError, type NewHistoryData } from '../parcel/parcel.service.js';
import { Payment } from '../payment/payment.model.js';
import { TrackingHistory } from '../tracking/trackingHistory.model.js';

/**
 * Repository seam for the operator module (same pattern as
 * `BookingRepo`/`PricingDeps`): the service contains all business rules and
 * branch/transition semantics; this layer only reads and conditionally
 * writes documents. Tests inject an in-memory implementation, so the whole
 * HTTP surface runs without a database.
 */

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------

export interface OperatorBranchRecord {
  id: string;
  branchCode: string;
  name: string;
  area: string;
  district: string;
  status: string;
}

/** Lightweight branch reference attached to every parcel row (display only). */
export interface OperatorBranchRef {
  id: string;
  code: string;
  name: string;
  district: string | null;
}

export interface OperatorParcelRecord {
  id: string;
  trackingId: string;
  status: string;
  originBranchId: string;
  destinationBranchId: string;
  currentBranchId: string | null;
  paymentStatus: string;
  weightGrams: number;
  paymentMethod: string;
  codProductAmountPoisha: number;
  totalDuePoisha: number;
  deliveryAttempts: number;
  lastFailureReason: string | null;
  /** Previous failure time — kept for transaction-rollback fidelity. */
  lastFailureAt: Date | null;
  deliveredAt: Date | null;
  statusUpdatedAt: Date;
  createdAt: Date;
}

export interface OperatorParcelRow extends OperatorParcelRecord {
  origin: OperatorBranchRef | null;
  destination: OperatorBranchRef | null;
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export interface OperatorParcelFilter {
  /** Immutable branch field the scope predicate targets. */
  field: 'originBranchId' | 'destinationBranchId' | 'currentBranchId';
  branchId: string;
  /** One status or a status list (both are exact-equality semantics). */
  status?: string | string[];
}

export interface OperatorListParams {
  filter: OperatorParcelFilter;
  search?: string;
  page: number;
  limit: number;
  sortField: 'createdAt' | 'trackingId';
  sortDirection: 1 | -1;
}

export interface OperatorPeriod {
  from: Date;
  to: Date;
}

// ---------------------------------------------------------------------------
// Transitions
// ---------------------------------------------------------------------------

export interface OperatorTransitionScope {
  field: 'originBranchId' | 'destinationBranchId' | 'currentBranchId';
  branchId: string;
  paymentStatus?: string;
}

export interface OperatorEventInput {
  eventType: TrackingEventType;
  fromStatus: ParcelStatus;
  toStatus: ParcelStatus;
  branchId: string;
  fromBranchId: string | null;
  toBranchId: string | null;
  /** Internal audit actor (database-design §5.4) — never returned to clients. */
  actorUserId: string;
  actorRole: ActorRole;
  /** Public-safe location captured at write time (§5.4), never rewritten. */
  branchSnapshot: { name: string; area: string; district: string } | null;
  failureReason: DeliveryFailureReason | null;
  note: string | null;
  attemptNo: number | null;
  occurredAt: Date;
  requestId: string | null;
}

export interface OperatorTransitionInput {
  parcelId: string;
  fromStatus: string;
  toStatus: string;
  /**
   * Evaluated atomically with the status change (business-workflows §14:
   * "conditional update on status; one wins"). Branch fields are immutable,
   * so only the status can race.
   */
  scope: OperatorTransitionScope;
  /** Fields written together with the status (plus `statusUpdatedAt`). */
  set: Record<string, string | number | Date | null>;
  /** Prior values of `set`/`statusUpdatedAt` for the standalone rollback. */
  previous: Record<string, string | number | Date | null>;
  event: OperatorEventInput;
}

export interface OperatorAppliedEvent {
  id: string;
  eventType: string;
  fromStatus: string | null;
  toStatus: string;
  occurredAt: Date;
  attemptNo: number | null;
  failureReason: string | null;
}

/**
 * `updated` — transition applied and its history row written.
 * `conflict` — the parcel already reached `toStatus` (duplicate/racing action).
 * `invalid`  — status or scope no longer matches (state moved on).
 */
export type OperatorTransitionOutcome =
  | { outcome: 'updated'; event: OperatorAppliedEvent }
  | { outcome: 'conflict' }
  | { outcome: 'invalid' };

export interface OperatorRepo {
  getBranch(branchId: string): Promise<OperatorBranchRecord | null>;
  /** Scoped read: only parcels connected to the branch (origin|destination|current). */
  getScopedParcel(branchId: string, parcelId: string): Promise<OperatorParcelRow | null>;
  listParcels(params: OperatorListParams): Promise<{ items: OperatorParcelRow[]; total: number }>;
  countParcels(filter: OperatorParcelFilter): Promise<number>;
  /** Sum of `PAID` COD payments collected by the branch inside the period. */
  sumCodCollected(branchId: string, period: OperatorPeriod): Promise<number>;
  applyTransition(input: OperatorTransitionInput): Promise<OperatorTransitionOutcome>;
}

// ---------------------------------------------------------------------------
// MongoDB implementation
// ---------------------------------------------------------------------------

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const buildParcelQuery = (
  filter: OperatorParcelFilter,
  search?: string,
): Record<string, unknown> => {
  const query: Record<string, unknown> = { [filter.field]: filter.branchId };
  if (filter.status) {
    query.status = Array.isArray(filter.status) ? { $in: filter.status } : filter.status;
  }
  if (search) {
    // Literal (escaped) substring on the tracking ID — no regex injection.
    query.trackingId = { $regex: escapeRegex(search), $options: 'i' };
  }
  return query;
};

const toBranchRef = (doc: {
  _id: unknown;
  branchCode: string;
  name: string;
  district?: string;
}): OperatorBranchRef => ({
  id: String(doc._id),
  code: doc.branchCode,
  name: doc.name,
  district: doc.district ?? null,
});

type LeanParcel = {
  _id: unknown;
  trackingId: string;
  status: string;
  originBranchId: unknown;
  destinationBranchId: unknown;
  currentBranchId: unknown;
  paymentStatus: string;
  weightGrams: number;
  paymentMethod: string;
  codProductAmountPoisha: number;
  totalDuePoisha: number;
  deliveryAttempts: number;
  lastFailureReason: string | null;
  lastFailureAt: Date | null;
  deliveredAt: Date | null;
  statusUpdatedAt: Date;
  createdAt: Date;
};

const toParcelRecord = (doc: LeanParcel): OperatorParcelRecord => ({
  id: String(doc._id),
  trackingId: doc.trackingId,
  status: doc.status,
  originBranchId: String(doc.originBranchId),
  destinationBranchId: String(doc.destinationBranchId),
  currentBranchId: doc.currentBranchId ? String(doc.currentBranchId) : null,
  paymentStatus: doc.paymentStatus,
  weightGrams: doc.weightGrams,
  paymentMethod: doc.paymentMethod,
  codProductAmountPoisha: doc.codProductAmountPoisha,
  totalDuePoisha: doc.totalDuePoisha,
  deliveryAttempts: doc.deliveryAttempts,
  lastFailureReason: doc.lastFailureReason,
  lastFailureAt: doc.lastFailureAt,
  deliveredAt: doc.deliveredAt ? new Date(doc.deliveredAt) : null,
  statusUpdatedAt: new Date(doc.statusUpdatedAt),
  createdAt: new Date(doc.createdAt),
});

/**
 * Attaches origin/destination branch references in one extra read — the list
 * and action responses must show branch names without N+1 queries.
 */
const hydrateRows = async (records: OperatorParcelRecord[]): Promise<OperatorParcelRow[]> => {
  const ids = new Set<string>();
  for (const record of records) {
    ids.add(record.originBranchId);
    ids.add(record.destinationBranchId);
  }
  if (ids.size === 0) return [];

  const branches = await Branch.find({ _id: { $in: [...ids] } })
    .lean()
    .select('branchCode name district');
  const byId = new Map(branches.map((branch) => [String(branch._id), branch]));

  return records.map((record) => {
    const origin = byId.get(record.originBranchId);
    const destination = byId.get(record.destinationBranchId);
    return {
      ...record,
      origin: origin ? toBranchRef(origin) : null,
      destination: destination ? toBranchRef(destination) : null,
    };
  });
};

/**
 * Maps the seam's string-based event to the append-only history document
 * (database-design §5.4): ids become ObjectIds, `locationText` stays null
 * (private free text is not used by operator events).
 */
const toHistoryDoc = (event: OperatorEventInput): Omit<NewHistoryData, 'parcelId'> => ({
  eventType: event.eventType,
  fromStatus: event.fromStatus,
  toStatus: event.toStatus,
  branchId: event.branchId ? new mongoose.Types.ObjectId(event.branchId) : null,
  fromBranchId: event.fromBranchId ? new mongoose.Types.ObjectId(event.fromBranchId) : null,
  toBranchId: event.toBranchId ? new mongoose.Types.ObjectId(event.toBranchId) : null,
  branchSnapshot: event.branchSnapshot,
  locationText: null,
  actorUserId: new mongoose.Types.ObjectId(event.actorUserId),
  actorRole: event.actorRole,
  failureReason: event.failureReason,
  note: event.note,
  attemptNo: event.attemptNo,
  occurredAt: event.occurredAt,
  requestId: event.requestId,
});

/**
 * Classifies a failed conditional update: the parcel already sits in the
 * target status → `conflict` (duplicate/racing action), otherwise the state
 * moved on → `invalid`.
 */
const classifyFailedTransition = async (
  input: OperatorTransitionInput,
): Promise<OperatorTransitionOutcome> => {
  const current = await Parcel.findById(input.parcelId).lean();
  if (!current) return { outcome: 'invalid' };
  return current.status === input.toStatus ? { outcome: 'conflict' } : { outcome: 'invalid' };
};

/**
 * Rolls a standalone (non-transactional) transition back when its history
 * row could not be written: no status change may exist without its history
 * row (database-design §5.4). Conditional on the status we wrote, so a
 * concurrent winner is never clobbered.
 */
const revertStandaloneTransition = async (input: OperatorTransitionInput): Promise<void> => {
  try {
    await Parcel.updateOne(
      { _id: input.parcelId, status: input.toStatus } as QueryFilter<IParcel>,
      {
        $set: {
          status: input.fromStatus,
          ...input.previous,
        },
      } as unknown as UpdateQuery<IParcel>,
    );
  } catch (revertError) {
    logger.error('operator_transition_revert_failed', {
      parcelId: input.parcelId,
      fromStatus: input.fromStatus,
      toStatus: input.toStatus,
      message: revertError instanceof Error ? revertError.message : String(revertError),
    });
  }
};

const mongoOperatorRepo: OperatorRepo = {
  getBranch: async (branchId) => {
    if (!mongoose.isValidObjectId(branchId)) return null;
    const branch = await Branch.findById(branchId)
      .lean()
      .select('branchCode name area district status');
    if (!branch) return null;
    return {
      id: String(branch._id),
      branchCode: branch.branchCode,
      name: branch.name,
      area: branch.area,
      district: branch.district,
      status: branch.status,
    };
  },

  getScopedParcel: async (branchId, parcelId) => {
    if (!mongoose.isValidObjectId(parcelId)) return null;
    const doc = await Parcel.findOne({
      _id: parcelId,
      ...buildOperatorBranchFilter(branchId),
    })
      .lean()
      .select(
        'trackingId status originBranchId destinationBranchId currentBranchId paymentStatus weightGrams paymentMethod codProductAmountPoisha totalDuePoisha deliveryAttempts lastFailureReason lastFailureAt deliveredAt statusUpdatedAt createdAt',
      );
    if (!doc) return null;
    const [row] = await hydrateRows([toParcelRecord(doc as LeanParcel)]);
    return row ?? null;
  },

  listParcels: async (params) => {
    const query = buildParcelQuery(params.filter, params.search);
    const [docs, total] = await Promise.all([
      Parcel.find(query)
        .sort({ [params.sortField]: params.sortDirection })
        .skip((params.page - 1) * params.limit)
        .limit(params.limit)
        .lean(),
      Parcel.countDocuments(query),
    ]);
    const items = await hydrateRows(docs.map((doc) => toParcelRecord(doc as LeanParcel)));
    return { items, total };
  },

  countParcels: async (filter) => Parcel.countDocuments(buildParcelQuery(filter)),

  sumCodCollected: async (branchId, period) => {
    if (!mongoose.isValidObjectId(branchId)) return 0;
    const payments = await Payment.find({
      branchId,
      kind: PAYMENT_KINDS.COD,
      status: PAYMENT_STATUSES.PAID,
      paidAt: { $gte: period.from, $lte: period.to },
    })
      .lean()
      .select('amountPoisha');
    return payments.reduce((sum, payment) => sum + payment.amountPoisha, 0);
  },

  applyTransition: async (input) => {
    const filter = {
      _id: input.parcelId,
      status: input.fromStatus,
      [input.scope.field]: input.scope.branchId,
      ...(input.scope.paymentStatus ? { paymentStatus: input.scope.paymentStatus } : {}),
    } as unknown as QueryFilter<IParcel>;
    const update = {
      $set: {
        status: input.toStatus,
        statusUpdatedAt: input.event.occurredAt,
        ...input.set,
      },
    } as unknown as UpdateQuery<IParcel>;
    const historyDoc = toHistoryDoc(input.event);

    const session = await mongoose.startSession();
    try {
      let outcome: OperatorTransitionOutcome = { outcome: 'invalid' };
      try {
        await session.withTransaction(async () => {
          const updated = await Parcel.findOneAndUpdate(filter, update, {
            new: true,
            session,
          }).lean();
          if (!updated) {
            outcome = await classifyFailedTransition(input);
            return;
          }
          const [created] = await TrackingHistory.create(
            [{ ...historyDoc, parcelId: updated._id }],
            { session },
          );
          outcome = {
            outcome: 'updated',
            event: {
              id: String(created._id),
              eventType: created.eventType,
              fromStatus: created.fromStatus,
              toStatus: created.toStatus,
              occurredAt: new Date(created.occurredAt),
              attemptNo: created.attemptNo,
              failureReason: created.failureReason,
            },
          };
        });
      } catch (error) {
        if (!isTransactionUnsupportedError(error)) throw error;
        // Documented standalone fallback (no replica set): conditional
        // update first, then the append-only history row; a failed history
        // insert rolls the status back (database-design §5.4).
        const updated = await Parcel.findOneAndUpdate(filter, update, { new: true }).lean();
        if (!updated) return classifyFailedTransition(input);
        try {
          const created = await TrackingHistory.create({ ...historyDoc, parcelId: updated._id });
          return {
            outcome: 'updated',
            event: {
              id: String(created._id),
              eventType: created.eventType,
              fromStatus: created.fromStatus,
              toStatus: created.toStatus,
              occurredAt: new Date(created.occurredAt),
              attemptNo: created.attemptNo,
              failureReason: created.failureReason,
            },
          };
        } catch (historyError) {
          await revertStandaloneTransition(input);
          throw historyError;
        }
      }
      return outcome;
    } finally {
      await session.endSession();
    }
  },
};

// ---------------------------------------------------------------------------
// Seam
// ---------------------------------------------------------------------------

let activeRepo: OperatorRepo = mongoOperatorRepo;

export const getOperatorRepo = (): OperatorRepo => activeRepo;

/** Test-only: inject the in-memory repo (mirrors `setBookingRepoForTesting`). */
export const setOperatorRepoForTesting = (repo: OperatorRepo | null): void => {
  activeRepo = repo ?? mongoOperatorRepo;
};
