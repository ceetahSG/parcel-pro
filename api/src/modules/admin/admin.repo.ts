import mongoose, { Types } from 'mongoose';
import { BRANCH_STATUSES } from '../../constants/index.js';
import type {
  BranchStatus,
  DeliveryFailureReason,
  ParcelPaymentStatus,
  ParcelStatus,
  PaymentKind,
  PaymentMethod,
  PaymentStatus,
} from '../../constants/index.js';
import { AppError } from '../../utils/errors.js';
import { getAuth } from '../auth/auth.config.js';
import { Branch } from '../branch/branch.model.js';
import type { IBranch } from '../branch/branch.interface.js';
import type { IParcel } from '../parcel/parcel.interface.js';
import { Parcel } from '../parcel/parcel.model.js';
import type { ITrackingHistory } from '../tracking/trackingHistory.interface.js';
import { TrackingHistory } from '../tracking/trackingHistory.model.js';
import type { IPayment, IPaymentEvent } from '../payment/payment.interface.js';
import { Payment } from '../payment/payment.model.js';
import { PaymentEvent } from '../payment/paymentEvent.model.js';

/**
 * Data access for the admin endpoints (docs/api-design.md §3.5, §5.11–§5.15).
 *
 * Every read that spans collections (parcels/payments with branch and
 * customer references) is enriched here in batch — `Promise.all` over
 * collected ids, never an N+1 per row. Dashboard metrics are MongoDB
 * `aggregate`/`countDocuments` calls so no endpoint loads a whole collection
 * into memory (ADM-01 efficiency).
 *
 * A seam (`setAdminRepoForTesting`) keeps the test suite DB-free, mirroring
 * the Stage 9 booking and Stage 12 operator repos.
 */

// ---------------------------------------------------------------------------
// Shared shapes
// ---------------------------------------------------------------------------

/** null bound = unbounded on that side (all-time when both are null). */
export interface AdminPeriod {
  from: Date | null;
  to: Date | null;
}

export interface AdminListResult<T> {
  items: T[];
  total: number;
}

export interface AdminBranchRef {
  id: string;
  branchCode: string;
  name: string;
  district: string;
}

export interface AdminUserRef {
  id: string;
  name: string;
  email: string;
}

export interface AdminBranchRecord {
  id: string;
  branchCode: string;
  name: string;
  addressLine: string;
  district: string;
  area: string;
  phone: string;
  status: BranchStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminBranchInput {
  branchCode: string;
  name: string;
  addressLine: string;
  district: string;
  area: string;
  phone: string;
}

export interface ParcelStatusCount {
  status: ParcelStatus;
  count: number;
}

export interface FailureReasonCount {
  reason: DeliveryFailureReason | null;
  count: number;
}

export interface PaymentOutcomeCount {
  status: PaymentStatus;
  count: number;
  amountPoisha: number;
}

export interface BranchCodTotal {
  branchId: string;
  count: number;
  amountPoisha: number;
}

export interface AdminPartyRecord {
  name: string;
  phone: string;
  addressLine: string;
  area: string;
  district: string;
  division: string;
}

/** Full parcel row (list and detail share one shape; refs are batch-loaded). */
export interface AdminParcelRecord {
  id: string;
  trackingId: string;
  status: ParcelStatus;
  paymentMethod: PaymentKind;
  paymentStatus: ParcelPaymentStatus;
  weightGrams: number;
  billableWeightKg: number;
  deliveryFeePoisha: number;
  codProductAmountPoisha: number;
  totalDuePoisha: number;
  declaredValuePoisha: number | null;
  category: string | null;
  description: string;
  deliveryAttempts: number;
  lastFailureReason: DeliveryFailureReason | null;
  deliveredAt: Date | null;
  cancelledAt: Date | null;
  cancellationReason: string | null;
  sender: AdminPartyRecord;
  receiver: AdminPartyRecord;
  customer: AdminUserRef | null;
  origin: AdminBranchRef | null;
  destination: AdminBranchRef | null;
  currentBranch: AdminBranchRef | null;
  statusUpdatedAt: Date;
  createdAt: Date;
}

/** Append-only history row (database-design §5.4) — read-only for admins. */
export interface AdminTimelineRecord {
  id: string;
  eventType: ITrackingHistory['eventType'];
  fromStatus: ParcelStatus | null;
  toStatus: ParcelStatus;
  occurredAt: Date;
  attemptNo: number | null;
  failureReason: DeliveryFailureReason | null;
  branch: ITrackingHistory['branchSnapshot'];
  actorRole: ITrackingHistory['actorRole'];
  note: string | null;
}

/**
 * Safe payment row. Gateway credentials are never selected: `gateway` keeps
 * only reconciliation fields (bank/card/status), no `sessionKey` or
 * `validationId`; event rows never expose the raw payload.
 */
export interface AdminPaymentRecord {
  id: string;
  parcelId: string;
  kind: PaymentKind;
  method: PaymentMethod;
  status: PaymentStatus;
  amountPoisha: number;
  amountDuePoisha: number;
  amountCollectedPoisha: number | null;
  currency: string;
  transactionId: string | null;
  attemptNo: number;
  initiatedAt: Date | null;
  paidAt: Date | null;
  failedAt: Date | null;
  cancelledAt: Date | null;
  collectedAt: Date | null;
  failureReason: string | null;
  refund: {
    status: PaymentStatus;
    reference: string | null;
    amountPoisha: number;
    processedAt: Date | null;
    note: string | null;
  } | null;
  gateway: {
    name: string;
    bankTransactionId: string | null;
    cardType: string | null;
    cardBrand: string | null;
    riskLevel: string | null;
    gatewayStatus: string | null;
  } | null;
  parcel: { id: string; trackingId: string; status: ParcelStatus; paymentStatus: ParcelPaymentStatus } | null;
  customer: AdminUserRef | null;
  branch: AdminBranchRef | null;
  collectedBy: AdminUserRef | null;
  createdAt: Date;
}

export interface AdminPaymentEventRecord {
  id: string;
  provider: string;
  eventType: string;
  signatureValid: boolean;
  processingStatus: string;
  result: string | null;
  error: string | null;
  receivedAt: Date;
  processedAt: Date | null;
}

export interface AdminBranchListParams {
  search?: string;
  status?: BranchStatus;
  page: number;
  limit: number;
}

export interface AdminParcelListParams {
  search?: string;
  status?: ParcelStatus;
  paymentStatus?: ParcelPaymentStatus;
  originBranchId?: string;
  destinationBranchId?: string;
  customerId?: string;
  sortField: 'createdAt' | 'trackingId';
  sortDir: 'asc' | 'desc';
  page: number;
  limit: number;
}

export interface AdminPaymentListParams {
  kind?: PaymentKind;
  method?: PaymentMethod;
  status?: PaymentStatus;
  branchId?: string;
  /** Calendar-date range in Asia/Dhaka, already resolved to UTC bounds. */
  period: AdminPeriod;
  page: number;
  limit: number;
}

export interface AdminRepo {
  // Dashboard (§5.11)
  countBranches(status?: BranchStatus): Promise<number>;
  countParcels(period: AdminPeriod): Promise<number>;
  countParcelsByStatus(period: AdminPeriod): Promise<ParcelStatusCount[]>;
  countFailedDeliveriesByReason(period: AdminPeriod): Promise<FailureReasonCount[]>;
  paymentsByOutcome(period: AdminPeriod): Promise<PaymentOutcomeCount[]>;
  countPaidPrepaid(period: AdminPeriod): Promise<number>;
  sumPrepaidRevenue(period: AdminPeriod): Promise<number>;
  sumCodCollected(period: AdminPeriod): Promise<number>;
  countPendingPrepaid(period: AdminPeriod): Promise<number>;
  countFailedPrepaid(period: AdminPeriod): Promise<number>;
  codTotalsByBranch(period: AdminPeriod): Promise<BranchCodTotal[]>;

  // Branches (§3.5)
  listBranches(params: AdminBranchListParams): Promise<AdminListResult<AdminBranchRecord>>;
  getBranch(id: string): Promise<AdminBranchRecord | null>;
  createBranch(input: AdminBranchInput): Promise<AdminBranchRecord>;
  updateBranch(id: string, patch: Partial<AdminBranchInput>): Promise<AdminBranchRecord | null>;
  setBranchStatus(id: string, status: BranchStatus): Promise<AdminBranchRecord | null>;
  aggregateBranchParcels(branchId: string): Promise<ParcelStatusCount[]>;

  // Parcels (§3.5)
  listParcels(params: AdminParcelListParams): Promise<AdminListResult<AdminParcelRecord>>;
  getParcel(id: string): Promise<AdminParcelRecord | null>;
  listParcelTimeline(parcelId: string): Promise<AdminTimelineRecord[]>;
  listParcelPayments(parcelId: string): Promise<AdminPaymentRecord[]>;

  // Payments (§5.15 — read-only)
  listPayments(params: AdminPaymentListParams): Promise<AdminListResult<AdminPaymentRecord>>;
  getPayment(id: string): Promise<AdminPaymentRecord | null>;
  listPaymentEvents(paymentId: string): Promise<AdminPaymentEventRecord[]>;
}

// ---------------------------------------------------------------------------
// MongoDB implementation
// ---------------------------------------------------------------------------

type BranchDoc = IBranch & { _id: Types.ObjectId; createdAt: Date; updatedAt: Date };
type ParcelDoc = IParcel & { _id: Types.ObjectId };
type PaymentDoc = IPayment & { _id: Types.ObjectId };
type HistoryDoc = ITrackingHistory & { _id: Types.ObjectId };
type EventDoc = IPaymentEvent & { _id: Types.ObjectId };

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const toBranchRef = (doc: { _id: Types.ObjectId; branchCode: string; name: string; district: string }): AdminBranchRef => ({
  id: String(doc._id),
  branchCode: doc.branchCode,
  name: doc.name,
  district: doc.district,
});

const toBranchRecord = (doc: BranchDoc): AdminBranchRecord => ({
  id: String(doc._id),
  branchCode: doc.branchCode,
  name: doc.name,
  addressLine: doc.addressLine,
  district: doc.district,
  area: doc.area,
  phone: doc.phone,
  status: doc.status ?? BRANCH_STATUSES.ACTIVE,
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
});

const toParty = (party: AdminParcelRecord['sender']): AdminPartyRecord => ({ ...party });

/** Batch-loads branch references for a page of rows (one query). */
const loadBranchRefs = async (ids: Array<string | null>): Promise<Map<string, AdminBranchRef>> => {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();
  const docs = await Branch.find({ _id: { $in: unique } })
    .select('branchCode name district')
    .lean();
  return new Map(
    docs.map((doc) => [String(doc._id), toBranchRef(doc as { _id: Types.ObjectId; branchCode: string; name: string; district: string })]),
  );
};

/**
 * Batch-loads customer/collector references through Better Auth's adapter
 * (`in` operator — users live in the auth collections, not a mongoose model).
 */
const loadUserRefs = async (ids: Array<string | null>): Promise<Map<string, AdminUserRef>> => {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();
  const auth = getAuth();
  const ctx = await auth.$context;
  const docs = await ctx.adapter.findMany({
    model: 'user',
    where: [{ field: 'id', operator: 'in', value: unique }],
  });
  return new Map(
    docs
      .filter((doc): doc is Record<string, unknown> & { id: string } => {
        const candidate = doc as { id?: unknown };
        return typeof candidate.id === 'string';
      })
      .map((doc) => [doc.id, { id: doc.id, name: String(doc.name ?? ''), email: String(doc.email ?? '') }]),
  );
};

const toParcelRecord = (
  doc: ParcelDoc,
  branches: Map<string, AdminBranchRef>,
  users: Map<string, AdminUserRef>,
): AdminParcelRecord => ({
  id: String(doc._id),
  trackingId: doc.trackingId,
  status: doc.status,
  paymentMethod: doc.paymentMethod,
  paymentStatus: doc.paymentStatus,
  weightGrams: doc.weightGrams,
  billableWeightKg: doc.billableWeightKg,
  deliveryFeePoisha: doc.deliveryFeePoisha,
  codProductAmountPoisha: doc.codProductAmountPoisha,
  totalDuePoisha: doc.totalDuePoisha,
  declaredValuePoisha: doc.declaredValuePoisha,
  category: doc.category,
  description: doc.description,
  deliveryAttempts: doc.deliveryAttempts,
  lastFailureReason: doc.lastFailureReason,
  deliveredAt: doc.deliveredAt,
  cancelledAt: doc.cancelledAt,
  cancellationReason: doc.cancellationReason,
  sender: toParty(doc.sender),
  receiver: toParty(doc.receiver),
  customer: users.get(String(doc.customerId)) ?? null,
  origin: branches.get(String(doc.originBranchId)) ?? null,
  destination: branches.get(String(doc.destinationBranchId)) ?? null,
  currentBranch: doc.currentBranchId ? (branches.get(String(doc.currentBranchId)) ?? null) : null,
  statusUpdatedAt: doc.statusUpdatedAt,
  createdAt: doc.createdAt,
});

const toPaymentRecord = (
  doc: PaymentDoc,
  parcels: Map<string, AdminParcelRecord>,
  branches: Map<string, AdminBranchRef>,
  users: Map<string, AdminUserRef>,
): AdminPaymentRecord => {
  const parcel = parcels.get(String(doc.parcelId)) ?? null;
  return {
    id: String(doc._id),
    parcelId: String(doc.parcelId),
    kind: doc.kind,
    method: doc.method,
    status: doc.status,
    amountPoisha: doc.amountPoisha,
    amountDuePoisha: doc.amountDuePoisha,
    amountCollectedPoisha: doc.amountCollectedPoisha,
    currency: doc.currency,
    transactionId: doc.transactionId,
    attemptNo: doc.attemptNo,
    initiatedAt: doc.initiatedAt,
    paidAt: doc.paidAt,
    failedAt: doc.failedAt,
    cancelledAt: doc.cancelledAt,
    collectedAt: doc.collectedAt,
    failureReason: doc.failureReason,
    refund: doc.refund
      ? {
          status: doc.refund.status,
          reference: doc.refund.reference ?? null,
          amountPoisha: doc.refund.amountPoisha,
          processedAt: doc.refund.processedAt ?? null,
          note: doc.refund.note ?? null,
        }
      : null,
    gateway: doc.gateway
      ? {
          name: doc.gateway.name,
          bankTransactionId: doc.gateway.bankTransactionId ?? null,
          cardType: doc.gateway.cardType ?? null,
          cardBrand: doc.gateway.cardBrand ?? null,
          riskLevel: doc.gateway.riskLevel ?? null,
          gatewayStatus: doc.gateway.gatewayStatus ?? null,
        }
      : null,
    parcel: parcel
      ? { id: parcel.id, trackingId: parcel.trackingId, status: parcel.status, paymentStatus: parcel.paymentStatus }
      : null,
    customer: users.get(String(doc.customerId)) ?? null,
    branch: doc.branchId ? (branches.get(String(doc.branchId)) ?? null) : null,
    collectedBy: doc.collectedByUserId ? (users.get(String(doc.collectedByUserId)) ?? null) : null,
    createdAt: doc.createdAt,
  };
};

/** Loads full parcels for a set of ids (one parcel query + batched refs). */
const loadParcelsByIds = async (ids: Array<string | null>): Promise<Map<string, AdminParcelRecord>> => {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();
  const docs = await Parcel.find({ _id: { $in: unique } }).lean();
  const branchIds: Array<string | null> = [];
  for (const doc of docs) {
    branchIds.push(String(doc.originBranchId), String(doc.destinationBranchId), doc.currentBranchId ? String(doc.currentBranchId) : null);
  }
  const [branches, users] = await Promise.all([
    loadBranchRefs(branchIds),
    loadUserRefs(docs.map((doc) => String(doc.customerId))),
  ]);
  return new Map(
    docs.map((doc) => [String(doc._id), toParcelRecord(doc as ParcelDoc, branches, users)]),
  );
};

const periodMatch = (period: AdminPeriod, field: string): Record<string, unknown> => {
  const condition: Record<string, Date> = {};
  if (period.from) condition.$gte = period.from;
  if (period.to) condition.$lte = period.to;
  return Object.keys(condition).length > 0 ? { [field]: condition } : {};
};

const mapWriteError = (error: unknown): AppError => {
  if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: number }).code === 11000) {
    return new AppError(409, 'CONFLICT', 'A branch with this code already exists.');
  }
  if (typeof error === 'object' && error !== null && 'name' in error && (error as { name?: string }).name === 'ValidationError') {
    return new AppError(400, 'VALIDATION_ERROR', 'Branch data is invalid.');
  }
  return error instanceof AppError ? error : new AppError(500, 'INTERNAL_ERROR', 'The branch could not be saved.');
};

export const mongoAdminRepo: AdminRepo = {
  // -------------------------------------------------------------------------
  // Dashboard
  // -------------------------------------------------------------------------

  countBranches: async (status) => Branch.countDocuments(status ? { status } : {}),

  countParcels: async (period) => Parcel.countDocuments(periodMatch(period, 'createdAt')),

  countParcelsByStatus: async (period) => {
    const rows = await Parcel.aggregate<{ _id: ParcelStatus; count: number }>([
      ...(Object.keys(periodMatch(period, 'createdAt')).length > 0
        ? [{ $match: periodMatch(period, 'createdAt') }]
        : []),
      { $group: { _id: '$status', count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]);
    return rows.map((row) => ({ status: row._id, count: row.count }));
  },

  countFailedDeliveriesByReason: async (period) => {
    const match: Record<string, unknown> = { status: 'DELIVERY_FAILED' };
    const createdAt = periodMatch(period, 'createdAt');
    if (Object.keys(createdAt).length > 0) match.createdAt = (createdAt as { createdAt: unknown }).createdAt;
    const rows = await Parcel.aggregate<{ _id: DeliveryFailureReason | null; count: number }>([
      { $match: match },
      { $group: { _id: '$lastFailureReason', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]);
    return rows.map((row) => ({ reason: row._id, count: row.count }));
  },

  paymentsByOutcome: async (period) => {
    const rows = await Payment.aggregate<{ _id: PaymentStatus; count: number; amount: number }>([
      ...(Object.keys(periodMatch(period, 'createdAt')).length > 0
        ? [{ $match: periodMatch(period, 'createdAt') }]
        : []),
      { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$amountPoisha' } } },
      { $sort: { _id: 1 } },
    ]);
    return rows.map((row) => ({ status: row._id, count: row.count, amountPoisha: row.amount }));
  },

  countPaidPrepaid: async (period) =>
    Payment.countDocuments({
      kind: 'PREPAID',
      status: 'PAID',
      ...periodMatch(period, 'paidAt'),
    }),

  sumPrepaidRevenue: async (period) => {
    const rows = await Payment.aggregate<{ total: number }>([
      { $match: { kind: 'PREPAID', status: 'PAID', ...periodMatch(period, 'paidAt') } },
      { $group: { _id: null, total: { $sum: '$amountPoisha' } } },
    ]);
    return rows[0]?.total ?? 0;
  },

  sumCodCollected: async (period) => {
    const rows = await Payment.aggregate<{ total: number }>([
      { $match: { kind: 'COD', status: 'PAID', ...periodMatch(period, 'paidAt') } },
      { $group: { _id: null, total: { $sum: '$amountPoisha' } } },
    ]);
    return rows[0]?.total ?? 0;
  },

  countPendingPrepaid: async (period) =>
    Payment.countDocuments({
      kind: 'PREPAID',
      status: { $in: ['INITIATED', 'PENDING'] },
      ...periodMatch(period, 'initiatedAt'),
    }),

  countFailedPrepaid: async (period) =>
    Payment.countDocuments({
      kind: 'PREPAID',
      status: 'FAILED',
      ...periodMatch(period, 'failedAt'),
    }),

  codTotalsByBranch: async (period) => {
    const rows = await Payment.aggregate<{ _id: Types.ObjectId; count: number; amount: number }>([
      { $match: { kind: 'COD', status: 'PAID', ...periodMatch(period, 'paidAt') } },
      { $group: { _id: '$branchId', count: { $sum: 1 }, amount: { $sum: '$amountPoisha' } } },
      { $sort: { amount: -1 } },
    ]);
    return rows.map((row) => ({
      branchId: row._id ? String(row._id) : '',
      count: row.count,
      amountPoisha: row.amount,
    }));
  },

  // -------------------------------------------------------------------------
  // Branches
  // -------------------------------------------------------------------------

  listBranches: async (params) => {
    const query: Record<string, unknown> = {};
    if (params.status) query.status = params.status;
    if (params.search) {
      const pattern = { $regex: escapeRegex(params.search), $options: 'i' };
      query.$or = [{ branchCode: pattern }, { name: pattern }, { district: pattern }, { area: pattern }];
    }
    const [docs, total] = await Promise.all([
      Branch.find(query)
        .sort({ branchCode: 1 })
        .skip((params.page - 1) * params.limit)
        .limit(params.limit)
        .lean(),
      Branch.countDocuments(query),
    ]);
    return { items: docs.map((doc) => toBranchRecord(doc as unknown as BranchDoc)), total };
  },

  getBranch: async (id) => {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await Branch.findById(id).lean();
    return doc ? toBranchRecord(doc as unknown as BranchDoc) : null;
  },

  createBranch: async (input) => {
    try {
      const doc = await Branch.create(input);
      return toBranchRecord(doc.toObject() as unknown as BranchDoc);
    } catch (error) {
      throw mapWriteError(error);
    }
  },

  updateBranch: async (id, patch) => {
    if (!mongoose.isValidObjectId(id)) return null;
    try {
      const doc = await Branch.findByIdAndUpdate(
        id,
        { $set: patch },
        { new: true, runValidators: true },
      ).lean();
      return doc ? toBranchRecord(doc as unknown as BranchDoc) : null;
    } catch (error) {
      throw mapWriteError(error);
    }
  },

  setBranchStatus: async (id, status) => {
    if (!mongoose.isValidObjectId(id)) return null;
    try {
      const doc = await Branch.findByIdAndUpdate(id, { $set: { status } }, { new: true }).lean();
      return doc ? toBranchRecord(doc as unknown as BranchDoc) : null;
    } catch (error) {
      throw mapWriteError(error);
    }
  },

  aggregateBranchParcels: async (branchId) => {
    if (!mongoose.isValidObjectId(branchId)) return [];
    const rows = await Parcel.aggregate<{ _id: ParcelStatus; count: number }>([
      { $match: { $or: [{ originBranchId: new Types.ObjectId(branchId) }, { destinationBranchId: new Types.ObjectId(branchId) }] } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]);
    return rows.map((row) => ({ status: row._id, count: row.count }));
  },

  // -------------------------------------------------------------------------
  // Parcels
  // -------------------------------------------------------------------------

  listParcels: async (params) => {
    const query: Record<string, unknown> = {};
    if (params.search) {
      // Literal (escaped) substring on the tracking ID — no regex injection.
      query.trackingId = { $regex: escapeRegex(params.search), $options: 'i' };
    }
    if (params.status) query.status = params.status;
    if (params.paymentStatus) query.paymentStatus = params.paymentStatus;
    if (params.originBranchId && mongoose.isValidObjectId(params.originBranchId)) {
      query.originBranchId = new Types.ObjectId(params.originBranchId);
    }
    if (params.destinationBranchId && mongoose.isValidObjectId(params.destinationBranchId)) {
      query.destinationBranchId = new Types.ObjectId(params.destinationBranchId);
    }
    if (params.customerId && mongoose.isValidObjectId(params.customerId)) {
      query.customerId = new Types.ObjectId(params.customerId);
    }

    const sort: Record<string, 1 | -1> = {
      [params.sortField]: params.sortDir === 'asc' ? 1 : -1,
    };

    const [docs, total] = await Promise.all([
      Parcel.find(query)
        .sort(sort)
        .skip((params.page - 1) * params.limit)
        .limit(params.limit)
        .lean(),
      Parcel.countDocuments(query),
    ]);

    const branchIds: Array<string | null> = [];
    for (const doc of docs) {
      branchIds.push(String(doc.originBranchId), String(doc.destinationBranchId), doc.currentBranchId ? String(doc.currentBranchId) : null);
    }
    const [branches, users] = await Promise.all([
      loadBranchRefs(branchIds),
      loadUserRefs(docs.map((doc) => String(doc.customerId))),
    ]);
    return {
      items: docs.map((doc) => toParcelRecord(doc as ParcelDoc, branches, users)),
      total,
    };
  },

  getParcel: async (id) => {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await Parcel.findById(id).lean();
    if (!doc) return null;
    const [branches, users] = await Promise.all([
      loadBranchRefs([
        String(doc.originBranchId),
        String(doc.destinationBranchId),
        doc.currentBranchId ? String(doc.currentBranchId) : null,
      ]),
      loadUserRefs([String(doc.customerId)]),
    ]);
    return toParcelRecord(doc as ParcelDoc, branches, users);
  },

  listParcelTimeline: async (parcelId) => {
    if (!mongoose.isValidObjectId(parcelId)) return [];
    const docs = await TrackingHistory.find({ parcelId: new Types.ObjectId(parcelId) })
      .select('eventType fromStatus toStatus occurredAt attemptNo failureReason branchSnapshot actorRole note')
      .sort({ occurredAt: 1, _id: 1 })
      .lean();
    return docs.map((doc) => {
      const row = doc as HistoryDoc;
      return {
        id: String(row._id),
        eventType: row.eventType,
        fromStatus: row.fromStatus,
        toStatus: row.toStatus,
        occurredAt: row.occurredAt,
        attemptNo: row.attemptNo,
        failureReason: row.failureReason,
        branch: row.branchSnapshot,
        actorRole: row.actorRole,
        note: row.note,
      } satisfies AdminTimelineRecord;
    });
  },

  listParcelPayments: async (parcelId) => {
    if (!mongoose.isValidObjectId(parcelId)) return [];
    const docs = await Payment.find({ parcelId: new Types.ObjectId(parcelId) })
      .sort({ createdAt: -1 })
      .lean();
    const [parcels, branches, users] = await Promise.all([
      loadParcelsByIds([parcelId]),
      loadBranchRefs(docs.map((doc) => (doc.branchId ? String(doc.branchId) : null))),
      loadUserRefs([
        ...docs.map((doc) => String(doc.customerId)),
        ...docs.map((doc) => (doc.collectedByUserId ? String(doc.collectedByUserId) : null)),
      ]),
    ]);
    return docs.map((doc) => toPaymentRecord(doc as PaymentDoc, parcels, branches, users));
  },

  // -------------------------------------------------------------------------
  // Payments (read-only)
  // -------------------------------------------------------------------------

  listPayments: async (params) => {
    const query: Record<string, unknown> = {};
    if (params.kind) query.kind = params.kind;
    if (params.method) query.method = params.method;
    if (params.status) query.status = params.status;
    if (params.branchId && mongoose.isValidObjectId(params.branchId)) {
      query.branchId = new Types.ObjectId(params.branchId);
    }
    const createdAt = periodMatch(params.period, 'createdAt');
    if (Object.keys(createdAt).length > 0) query.createdAt = createdAt.createdAt;

    const [docs, total] = await Promise.all([
      Payment.find(query)
        .sort({ createdAt: -1 })
        .skip((params.page - 1) * params.limit)
        .limit(params.limit)
        .lean(),
      Payment.countDocuments(query),
    ]);

    const [parcels, branches, users] = await Promise.all([
      loadParcelsByIds(docs.map((doc) => String(doc.parcelId))),
      loadBranchRefs(docs.map((doc) => (doc.branchId ? String(doc.branchId) : null))),
      loadUserRefs([
        ...docs.map((doc) => String(doc.customerId)),
        ...docs.map((doc) => (doc.collectedByUserId ? String(doc.collectedByUserId) : null)),
      ]),
    ]);
    return {
      items: docs.map((doc) => toPaymentRecord(doc as PaymentDoc, parcels, branches, users)),
      total,
    };
  },

  getPayment: async (id) => {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await Payment.findById(id).lean();
    if (!doc) return null;
    const [parcels, branches, users] = await Promise.all([
      loadParcelsByIds([String(doc.parcelId)]),
      loadBranchRefs([doc.branchId ? String(doc.branchId) : null]),
      loadUserRefs([
        String(doc.customerId),
        ...(doc.collectedByUserId ? [String(doc.collectedByUserId)] : []),
      ]),
    ]);
    return toPaymentRecord(doc as PaymentDoc, parcels, branches, users);
  },

  listPaymentEvents: async (paymentId) => {
    if (!mongoose.isValidObjectId(paymentId)) return [];
    const docs = await PaymentEvent.find({ paymentId: new Types.ObjectId(paymentId) })
      .select('provider eventType signatureValid processingStatus result error receivedAt processedAt')
      .sort({ receivedAt: 1, _id: 1 })
      .lean();
    return docs.map((doc) => {
      const row = doc as EventDoc;
      return {
        id: String(row._id),
        provider: row.provider,
        eventType: row.eventType,
        signatureValid: row.signatureValid,
        processingStatus: row.processingStatus,
        result: row.result,
        error: row.error,
        receivedAt: row.receivedAt,
        processedAt: row.processedAt,
      } satisfies AdminPaymentEventRecord;
    });
  },
};

let activeRepo: AdminRepo = mongoAdminRepo;

export const getAdminRepo = (): AdminRepo => activeRepo;

export const setAdminRepoForTesting = (repo: AdminRepo | null): void => {
  activeRepo = repo ?? mongoAdminRepo;
};
