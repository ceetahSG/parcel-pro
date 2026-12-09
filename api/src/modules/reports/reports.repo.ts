import mongoose, { Types } from 'mongoose';
import {
  PARCEL_STATUSES,
  TRACKING_EVENT_TYPES,
  type BranchStatus,
  type ParcelPaymentStatus,
  type ParcelStatus,
  type PaymentKind,
  type PaymentMethod,
  type PaymentStatus,
} from '../../constants/index.js';
import type { AdminBranchRef, AdminListResult, AdminPeriod } from '../admin/admin.repo.js';
import { Branch } from '../branch/branch.model.js';
import { Parcel } from '../parcel/parcel.model.js';
import type { IParcel } from '../parcel/parcel.interface.js';
import { Payment } from '../payment/payment.model.js';
import type { IPayment } from '../payment/payment.interface.js';
import { TrackingHistory } from '../tracking/trackingHistory.model.js';

export interface BookingsTrendPoint {
  date: string;
  booked: number;
  delivered: number;
  cancelled: number;
  deliveryChargesPoisha: number;
}

export interface CollectionsTrendPoint {
  date: string;
  prepaidPoisha: number;
  codPoisha: number;
  prepaidCount: number;
  codCount: number;
}

export interface ParcelReportFilter {
  period: AdminPeriod;
  status?: ParcelStatus;
  paymentMethod?: PaymentKind;
  paymentStatus?: ParcelPaymentStatus;
  originBranchId?: string;
  destinationBranchId?: string;
  search?: string;
  sortField: 'createdAt' | 'trackingId';
  sortDir: 'asc' | 'desc';
  page: number;
  limit: number;
}

export interface ParcelReportRow {
  id: string;
  trackingId: string;
  createdAt: Date;
  status: ParcelStatus;
  paymentMethod: PaymentKind;
  paymentStatus: ParcelPaymentStatus;
  deliveryFeePoisha: number;
  codProductAmountPoisha: number;
  totalDuePoisha: number;
  origin: AdminBranchRef | null;
  destination: AdminBranchRef | null;
}

export interface BranchPerformanceRow {
  branch: {
    id: string;
    branchCode: string;
    name: string;
    district: string;
    status: BranchStatus;
  };
  received: number;
  dispatched: number;
  delivered: number;
  failedDeliveries: number;
  currentlyAtBranch: number;
  deliverySuccessRate: number | null;
}

export interface PaymentReportFilter {
  period: AdminPeriod;
  kind?: PaymentKind;
  method?: PaymentMethod;
  status?: PaymentStatus;
  branchId?: string;
  search?: string;
  page: number;
  limit: number;
}

export interface PaymentReportRow {
  id: string;
  parcelId: string;
  trackingId: string | null;
  kind: PaymentKind;
  method: PaymentMethod;
  status: PaymentStatus;
  amountPoisha: number;
  amountDuePoisha: number;
  amountCollectedPoisha: number | null;
  currency: string;
  transactionId: string | null;
  bankTransactionId: string | null;
  refundReference: string | null;
  attemptNo: number;
  branch: AdminBranchRef | null;
  initiatedAt: Date | null;
  paidAt: Date | null;
  failedAt: Date | null;
  collectedAt: Date | null;
  createdAt: Date;
}

export interface PaymentReportSummary {
  prepaid: {
    paidCount: number;
    paidAmountPoisha: number;
    pendingCount: number;
    pendingAmountPoisha: number;
    failedCount: number;
    failedAmountPoisha: number;
    cancelledCount: number;
    refundPendingCount: number;
    refundedCount: number;
  };
  cod: {
    paidCount: number;
    paidAmountPoisha: number;
    collectedCashPoisha: number;
  };
  totalCollectedPoisha: number;
}

export interface ReportsRepo {
  sumParcelDeliveryCharges(period: AdminPeriod): Promise<number>;
  bookingsTrend(period: AdminPeriod): Promise<BookingsTrendPoint[]>;
  collectionsTrend(period: AdminPeriod): Promise<CollectionsTrendPoint[]>;
  listParcelReport(
    params: ParcelReportFilter,
  ): Promise<AdminListResult<ParcelReportRow> & { totalDeliveryChargesPoisha: number }>;
  streamParcelReport(
    params: Omit<ParcelReportFilter, 'page' | 'limit'>,
  ): AsyncIterable<ParcelReportRow[]>;
  branchPerformance(period: AdminPeriod, branchId?: string): Promise<BranchPerformanceRow[]>;
  listPaymentReport(
    params: PaymentReportFilter,
  ): Promise<AdminListResult<PaymentReportRow> & { summary: PaymentReportSummary }>;
  streamPaymentReport(
    params: Omit<PaymentReportFilter, 'page' | 'limit'>,
  ): AsyncIterable<PaymentReportRow[]>;
}

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const periodMatch = (period: AdminPeriod, field: string): Record<string, unknown> => {
  const condition: Record<string, Date> = {};
  if (period.from) condition.$gte = period.from;
  if (period.to) condition.$lte = period.to;
  return Object.keys(condition).length > 0 ? { [field]: condition } : {};
};

const loadBranchRefs = async (ids: Array<string | null>): Promise<Map<string, AdminBranchRef>> => {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();
  const docs = await Branch.find({ _id: { $in: unique } })
    .select('branchCode name district')
    .lean();
  return new Map(
    docs.map((doc) => [
      String(doc._id),
      {
        id: String(doc._id),
        branchCode: doc.branchCode,
        name: doc.name,
        district: doc.district,
      },
    ]),
  );
};

const loadTrackingIdsByParcelIds = async (
  ids: Array<string | null>,
): Promise<Map<string, string>> => {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();
  const docs = await Parcel.find({ _id: { $in: unique } })
    .select('trackingId')
    .lean();
  return new Map(docs.map((doc) => [String(doc._id), doc.trackingId]));
};

const buildParcelMatch = (params: Omit<ParcelReportFilter, 'page' | 'limit' | 'sortField' | 'sortDir'>) => {
  const query: Record<string, unknown> = {
    ...periodMatch(params.period, 'createdAt'),
  };
  if (params.search) {
    query.trackingId = { $regex: escapeRegex(params.search), $options: 'i' };
  }
  if (params.status) query.status = params.status;
  if (params.paymentMethod) query.paymentMethod = params.paymentMethod;
  if (params.paymentStatus) query.paymentStatus = params.paymentStatus;
  if (params.originBranchId && mongoose.isValidObjectId(params.originBranchId)) {
    query.originBranchId = new Types.ObjectId(params.originBranchId);
  }
  if (params.destinationBranchId && mongoose.isValidObjectId(params.destinationBranchId)) {
    query.destinationBranchId = new Types.ObjectId(params.destinationBranchId);
  }
  return query;
};

/**
 * Period semantics match the approved dashboard definitions
 * (business-workflows §13.1): money is counted when it settled (`paidAt`),
 * pending attempts when initiated (`initiatedAt`), failed attempts when they
 * failed (`failedAt`) and cancelled attempts when cancelled (`cancelledAt`).
 * Filtering attempts by creation time would make this report disagree with
 * the admin dashboard and the collections chart for the same date range.
 * Rows, summary and CSV export all share this single match, so the numbers
 * reconcile and each attempt is counted exactly once.
 */
const buildPaymentMatch = (params: Omit<PaymentReportFilter, 'page' | 'limit'>) => {
  const query: Record<string, unknown> = {};

  const periodBranches: Array<Record<string, unknown>> = [];
  if (params.period.from || params.period.to) {
    periodBranches.push(
      {
        status: { $in: ['PAID', 'REFUND_PENDING', 'REFUNDED'] },
        ...periodMatch(params.period, 'paidAt'),
      },
      {
        status: { $in: ['INITIATED', 'PENDING'] },
        ...periodMatch(params.period, 'initiatedAt'),
      },
      { status: 'FAILED', ...periodMatch(params.period, 'failedAt') },
      { status: 'CANCELLED', ...periodMatch(params.period, 'cancelledAt') },
    );
  }

  const searchBranches: Array<Record<string, unknown>> = [];
  if (params.search) {
    const pattern = { $regex: escapeRegex(params.search), $options: 'i' };
    searchBranches.push(
      { transactionId: pattern },
      { 'gateway.bankTransactionId': pattern },
      { 'refund.reference': pattern },
    );
  }

  if (periodBranches.length > 0 && searchBranches.length > 0) {
    query.$and = [{ $or: periodBranches }, { $or: searchBranches }];
  } else if (periodBranches.length > 0) {
    query.$or = periodBranches;
  } else if (searchBranches.length > 0) {
    query.$or = searchBranches;
  }

  if (params.kind) query.kind = params.kind;
  if (params.method) query.method = params.method;
  if (params.status) query.status = params.status;
  if (params.branchId && mongoose.isValidObjectId(params.branchId)) {
    query.branchId = new Types.ObjectId(params.branchId);
  }
  if (params.search) {
    const pattern = { $regex: escapeRegex(params.search), $options: 'i' };
    query.$or = [
      { transactionId: pattern },
      { 'gateway.bankTransactionId': pattern },
      { 'refund.reference': pattern },
    ];
  }
  return query;
};

type ParcelDoc = IParcel & { _id: Types.ObjectId };
type PaymentDoc = IPayment & { _id: Types.ObjectId };

const mapParcelDocs = async (docs: ParcelDoc[]): Promise<ParcelReportRow[]> => {
  const branchIds: Array<string | null> = [];
  for (const doc of docs) {
    branchIds.push(String(doc.originBranchId), String(doc.destinationBranchId));
  }
  const branches = await loadBranchRefs(branchIds);

  return docs.map((doc) => ({
    id: String(doc._id),
    trackingId: doc.trackingId,
    createdAt: doc.createdAt,
    status: doc.status,
    paymentMethod: doc.paymentMethod,
    paymentStatus: doc.paymentStatus,
    deliveryFeePoisha: doc.deliveryFeePoisha,
    codProductAmountPoisha: doc.codProductAmountPoisha,
    totalDuePoisha: doc.totalDuePoisha,
    origin: branches.get(String(doc.originBranchId)) ?? null,
    destination: branches.get(String(doc.destinationBranchId)) ?? null,
  }));
};

const mapPaymentDocs = async (docs: PaymentDoc[]): Promise<PaymentReportRow[]> => {
  const [trackingIds, branches] = await Promise.all([
    loadTrackingIdsByParcelIds(docs.map((doc) => String(doc.parcelId))),
    loadBranchRefs(docs.map((doc) => (doc.branchId ? String(doc.branchId) : null))),
  ]);

  return docs.map((doc) => ({
    id: String(doc._id),
    parcelId: String(doc.parcelId),
    trackingId: trackingIds.get(String(doc.parcelId)) ?? null,
    kind: doc.kind,
    method: doc.method,
    status: doc.status,
    amountPoisha: doc.amountPoisha,
    amountDuePoisha: doc.amountDuePoisha,
    amountCollectedPoisha: doc.amountCollectedPoisha,
    currency: doc.currency,
    transactionId: doc.transactionId,
    bankTransactionId: doc.gateway?.bankTransactionId ?? null,
    refundReference: doc.refund?.reference ?? null,
    attemptNo: doc.attemptNo,
    branch: doc.branchId ? (branches.get(String(doc.branchId)) ?? null) : null,
    initiatedAt: doc.initiatedAt,
    paidAt: doc.paidAt,
    failedAt: doc.failedAt,
    collectedAt: doc.collectedAt,
    createdAt: doc.createdAt,
  }));
};

const EXPORT_CHUNK_SIZE = 200;

export const mongoReportsRepo: ReportsRepo = {
  sumParcelDeliveryCharges: async (period) => {
    const match = periodMatch(period, 'createdAt');
    const rows = await Parcel.aggregate<{ total: number }>([
      ...(Object.keys(match).length > 0 ? [{ $match: match }] : []),
      { $group: { _id: null, total: { $sum: '$deliveryFeePoisha' } } },
    ]);
    return rows[0]?.total ?? 0;
  },

  bookingsTrend: async (period) => {
    const match = periodMatch(period, 'createdAt');
    const rows = await Parcel.aggregate<{
      _id: string;
      booked: number;
      delivered: number;
      cancelled: number;
      deliveryChargesPoisha: number;
    }>([
      ...(Object.keys(match).length > 0 ? [{ $match: match }] : []),
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m-%d',
              date: '$createdAt',
              timezone: '+06:00',
            },
          },
          booked: { $sum: 1 },
          delivered: {
            $sum: { $cond: [{ $eq: ['$status', PARCEL_STATUSES.DELIVERED] }, 1, 0] },
          },
          cancelled: {
            $sum: { $cond: [{ $eq: ['$status', PARCEL_STATUSES.CANCELLED] }, 1, 0] },
          },
          deliveryChargesPoisha: { $sum: '$deliveryFeePoisha' },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    return rows.map((row) => ({
      date: row._id,
      booked: row.booked,
      delivered: row.delivered,
      cancelled: row.cancelled,
      deliveryChargesPoisha: row.deliveryChargesPoisha,
    }));
  },

  collectionsTrend: async (period) => {
    const match = {
      status: 'PAID',
      paidAt: { $ne: null },
      ...periodMatch(period, 'paidAt'),
    };
    const rows = await Payment.aggregate<{
      _id: string;
      prepaidPoisha: number;
      codPoisha: number;
      prepaidCount: number;
      codCount: number;
    }>([
      { $match: match },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m-%d',
              date: '$paidAt',
              timezone: '+06:00',
            },
          },
          prepaidPoisha: {
            $sum: { $cond: [{ $eq: ['$kind', 'PREPAID'] }, '$amountPoisha', 0] },
          },
          codPoisha: {
            $sum: { $cond: [{ $eq: ['$kind', 'COD'] }, '$amountPoisha', 0] },
          },
          prepaidCount: {
            $sum: { $cond: [{ $eq: ['$kind', 'PREPAID'] }, 1, 0] },
          },
          codCount: {
            $sum: { $cond: [{ $eq: ['$kind', 'COD'] }, 1, 0] },
          },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    return rows.map((row) => ({
      date: row._id,
      prepaidPoisha: row.prepaidPoisha,
      codPoisha: row.codPoisha,
      prepaidCount: row.prepaidCount,
      codCount: row.codCount,
    }));
  },

  listParcelReport: async (params) => {
    const query = buildParcelMatch(params);
    const sort: Record<string, 1 | -1> = {
      [params.sortField]: params.sortDir === 'asc' ? 1 : -1,
    };

    const [docs, total, chargeRows] = await Promise.all([
      Parcel.find(query)
        .select(
          'trackingId createdAt status paymentMethod paymentStatus deliveryFeePoisha codProductAmountPoisha totalDuePoisha originBranchId destinationBranchId',
        )
        .sort(sort)
        .skip((params.page - 1) * params.limit)
        .limit(params.limit)
        .lean(),
      Parcel.countDocuments(query),
      Parcel.aggregate<{ total: number }>([
        ...(Object.keys(query).length > 0 ? [{ $match: query }] : []),
        { $group: { _id: null, total: { $sum: '$deliveryFeePoisha' } } },
      ]),
    ]);

    const items = await mapParcelDocs(docs as ParcelDoc[]);
    return {
      items,
      total,
      totalDeliveryChargesPoisha: chargeRows[0]?.total ?? 0,
    };
  },

  streamParcelReport: async function* (params) {
    const query = buildParcelMatch(params);
    const sort: Record<string, 1 | -1> = {
      [params.sortField]: params.sortDir === 'asc' ? 1 : -1,
    };

    const cursor = Parcel.find(query)
      .select(
        'trackingId createdAt status paymentMethod paymentStatus deliveryFeePoisha codProductAmountPoisha totalDuePoisha originBranchId destinationBranchId',
      )
      .sort(sort)
      .lean()
      .cursor({ batchSize: EXPORT_CHUNK_SIZE });

    let chunk: ParcelDoc[] = [];
    for await (const doc of cursor) {
      chunk.push(doc as ParcelDoc);
      if (chunk.length >= EXPORT_CHUNK_SIZE) {
        yield await mapParcelDocs(chunk);
        chunk = [];
      }
    }
    if (chunk.length > 0) {
      yield await mapParcelDocs(chunk);
    }
  },

  branchPerformance: async (period, branchId) => {
    const branchFilter: Record<string, unknown> = {};
    if (branchId && mongoose.isValidObjectId(branchId)) {
      branchFilter._id = new Types.ObjectId(branchId);
    }

    const branches = await Branch.find(branchFilter)
      .select('branchCode name district status')
      .sort({ branchCode: 1 })
      .lean();

    if (branches.length === 0) return [];

    const historyMatch: Record<string, unknown> = {
      eventType: {
        $in: [
          TRACKING_EVENT_TYPES.RECEIVED_AT_ORIGIN,
          TRACKING_EVENT_TYPES.RECEIVED_AT_DESTINATION,
          TRACKING_EVENT_TYPES.DISPATCHED,
          TRACKING_EVENT_TYPES.DELIVERED,
          TRACKING_EVENT_TYPES.DELIVERY_FAILED,
        ],
      },
      ...periodMatch(period, 'occurredAt'),
    };
    if (branchId && mongoose.isValidObjectId(branchId)) {
      const objId = new Types.ObjectId(branchId);
      historyMatch.$or = [{ branchId: objId }, { fromBranchId: objId }];
    }

    const custodyMatch: Record<string, unknown> = {
      currentBranchId: { $ne: null },
      status: {
        $in: [
          PARCEL_STATUSES.RECEIVED_AT_ORIGIN,
          PARCEL_STATUSES.RECEIVED_AT_DESTINATION,
          PARCEL_STATUSES.DELIVERY_FAILED,
        ],
      },
    };
    if (branchId && mongoose.isValidObjectId(branchId)) {
      custodyMatch.currentBranchId = new Types.ObjectId(branchId);
    }

    const [eventRows, custodyRows] = await Promise.all([
      TrackingHistory.aggregate<{
        _id: { branchId: Types.ObjectId | null; eventType: string };
        count: number;
      }>([
        { $match: historyMatch },
        {
          $project: {
            eventType: 1,
            effectiveBranchId: {
              $cond: [
                { $eq: ['$eventType', TRACKING_EVENT_TYPES.DISPATCHED] },
                { $ifNull: ['$fromBranchId', '$branchId'] },
                '$branchId',
              ],
            },
          },
        },
        { $match: { effectiveBranchId: { $ne: null } } },
        {
          $group: {
            _id: { branchId: '$effectiveBranchId', eventType: '$eventType' },
            count: { $sum: 1 },
          },
        },
      ]),
      Parcel.aggregate<{ _id: Types.ObjectId; count: number }>([
        { $match: custodyMatch },
        { $group: { _id: '$currentBranchId', count: { $sum: 1 } } },
      ]),
    ]);

    const byBranch = new Map<
      string,
      {
        received: number;
        dispatched: number;
        delivered: number;
        failedDeliveries: number;
        currentlyAtBranch: number;
      }
    >();

    for (const branch of branches) {
      byBranch.set(String(branch._id), {
        received: 0,
        dispatched: 0,
        delivered: 0,
        failedDeliveries: 0,
        currentlyAtBranch: 0,
      });
    }

    for (const row of eventRows) {
      const id = row._id.branchId ? String(row._id.branchId) : '';
      const entry = byBranch.get(id);
      if (!entry) continue;
      switch (row._id.eventType) {
        case TRACKING_EVENT_TYPES.RECEIVED_AT_ORIGIN:
        case TRACKING_EVENT_TYPES.RECEIVED_AT_DESTINATION:
          entry.received += row.count;
          break;
        case TRACKING_EVENT_TYPES.DISPATCHED:
          entry.dispatched += row.count;
          break;
        case TRACKING_EVENT_TYPES.DELIVERED:
          entry.delivered += row.count;
          break;
        case TRACKING_EVENT_TYPES.DELIVERY_FAILED:
          entry.failedDeliveries += row.count;
          break;
      }
    }

    for (const row of custodyRows) {
      const entry = byBranch.get(String(row._id));
      if (entry) {
        entry.currentlyAtBranch = row.count;
      }
    }

    return branches.map((branch) => {
      const id = String(branch._id);
      const stats = byBranch.get(id)!;
      const totalOutcomes = stats.delivered + stats.failedDeliveries;
      return {
        branch: {
          id,
          branchCode: branch.branchCode,
          name: branch.name,
          district: branch.district,
          status: branch.status,
        },
        received: stats.received,
        dispatched: stats.dispatched,
        delivered: stats.delivered,
        failedDeliveries: stats.failedDeliveries,
        currentlyAtBranch: stats.currentlyAtBranch,
        deliverySuccessRate:
          totalOutcomes > 0 ? Math.round((stats.delivered / totalOutcomes) * 1000) / 10 : null,
      };
    });
  },

  listPaymentReport: async (params) => {
    const query = buildPaymentMatch(params);

    const [docs, total, summaryRows] = await Promise.all([
      Payment.find(query)
        .select(
          'parcelId kind method status amountPoisha amountDuePoisha amountCollectedPoisha currency transactionId attemptNo branchId initiatedAt paidAt failedAt collectedAt createdAt gateway.bankTransactionId refund.reference',
        )
        .sort({ createdAt: -1 })
        .skip((params.page - 1) * params.limit)
        .limit(params.limit)
        .lean(),
      Payment.countDocuments(query),
      Payment.aggregate<{
        _id: { kind: PaymentKind; status: PaymentStatus };
        count: number;
        amountPoisha: number;
        collectedCashPoisha: number;
      }>([
        ...(Object.keys(query).length > 0 ? [{ $match: query }] : []),
        {
          $group: {
            _id: { kind: '$kind', status: '$status' },
            count: { $sum: 1 },
            amountPoisha: { $sum: '$amountPoisha' },
            collectedCashPoisha: { $sum: { $ifNull: ['$amountCollectedPoisha', 0] } },
          },
        },
      ]),
    ]);

    const summary: PaymentReportSummary = {
      prepaid: {
        paidCount: 0,
        paidAmountPoisha: 0,
        pendingCount: 0,
        pendingAmountPoisha: 0,
        failedCount: 0,
        failedAmountPoisha: 0,
        cancelledCount: 0,
        refundPendingCount: 0,
        refundedCount: 0,
      },
      cod: {
        paidCount: 0,
        paidAmountPoisha: 0,
        collectedCashPoisha: 0,
      },
      totalCollectedPoisha: 0,
    };

    for (const row of summaryRows) {
      if (row._id.kind === 'PREPAID') {
        switch (row._id.status) {
          case 'PAID':
            summary.prepaid.paidCount += row.count;
            summary.prepaid.paidAmountPoisha += row.amountPoisha;
            break;
          case 'INITIATED':
          case 'PENDING':
            summary.prepaid.pendingCount += row.count;
            summary.prepaid.pendingAmountPoisha += row.amountPoisha;
            break;
          case 'FAILED':
            summary.prepaid.failedCount += row.count;
            summary.prepaid.failedAmountPoisha += row.amountPoisha;
            break;
          case 'CANCELLED':
            summary.prepaid.cancelledCount += row.count;
            break;
          case 'REFUND_PENDING':
            summary.prepaid.refundPendingCount += row.count;
            break;
          case 'REFUNDED':
            summary.prepaid.refundedCount += row.count;
            break;
        }
      } else if (row._id.kind === 'COD' && row._id.status === 'PAID') {
        summary.cod.paidCount += row.count;
        summary.cod.paidAmountPoisha += row.amountPoisha;
        summary.cod.collectedCashPoisha += row.collectedCashPoisha;
      }
    }

    summary.totalCollectedPoisha =
      summary.prepaid.paidAmountPoisha + summary.cod.paidAmountPoisha;

    const items = await mapPaymentDocs(docs as PaymentDoc[]);
    return { items, total, summary };
  },

  streamPaymentReport: async function* (params) {
    const query = buildPaymentMatch(params);
    const cursor = Payment.find(query)
      .select(
        'parcelId kind method status amountPoisha amountDuePoisha amountCollectedPoisha currency transactionId attemptNo branchId initiatedAt paidAt failedAt collectedAt createdAt gateway.bankTransactionId refund.reference',
      )
      .sort({ createdAt: -1 })
      .lean()
      .cursor({ batchSize: EXPORT_CHUNK_SIZE });

    let chunk: PaymentDoc[] = [];
    for await (const doc of cursor) {
      chunk.push(doc as PaymentDoc);
      if (chunk.length >= EXPORT_CHUNK_SIZE) {
        yield await mapPaymentDocs(chunk);
        chunk = [];
      }
    }
    if (chunk.length > 0) {
      yield await mapPaymentDocs(chunk);
    }
  },
};

let activeRepo: ReportsRepo = mongoReportsRepo;

export const getReportsRepo = (): ReportsRepo => activeRepo;

export const setReportsRepoForTesting = (repo: ReportsRepo | null): void => {
  activeRepo = repo ?? mongoReportsRepo;
};
