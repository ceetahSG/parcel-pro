import type { z } from 'zod';
import {
  ERROR_CODES,
  PARCEL_STATUSES,
  USER_ROLES,
  type ParcelStatus,
} from '../../constants/index.js';
import { AppError } from '../../utils/errors.js';
import {
  DAY_MS,
  dhakaDateString,
  parseDhakaDate,
  periodValidationError,
} from '../../utils/dhaka-period.js';
import { getAuth } from '../auth/auth.config.js';
import {
  getAdminRepo,
  setAdminRepoForTesting,
  type AdminBranchInput,
  type AdminBranchListParams,
  type AdminBranchRecord,
  type AdminBranchRef,
  type AdminParcelListParams,
  type AdminParcelRecord,
  type AdminPaymentListParams,
  type AdminPaymentRecord,
  type AdminPeriod,
  type AdminTimelineRecord,
  type BranchCodTotal,
  type FailureReasonCount,
  type ParcelStatusCount,
  type PaymentOutcomeCount,
} from './admin.repo.js';
import type {
  adminParcelListQuerySchema,
  adminPaymentListQuerySchema,
} from './admin.validation.js';

/**
 * Admin business logic (docs/api-design.md §3.5, §5.11–§5.15).
 *
 * Metric definitions (ADM-01 — every number is reproducible):
 *
 * - Point-in-time (never date-scoped): `customers`, `operators`, `branches`,
 *   `activeBranches` — current account/branch counts.
 * - Parcel metrics (`parcels`, `parcelsByStatus`, `inTransit`, `delivered`,
 *   `failedDeliveries`) cover parcels **created** in the period and report
 *   their **current** status; all-time when no range is given.
 * - Money (`prepaidRevenuePoisha`, `codCollectedPoisha`) counts payments
 *   **settled** (`paidAt`) in the period.
 * - Attempt counters (`successfulPrepaidPayments`, `pendingPrepaid`,
 *   `failedPayments`) and `paymentsByOutcome` use the payment's own outcome
 *   timestamp (paidAt / initiatedAt / failedAt, else createdAt).
 *
 * All Asia/Dhaka calendar boundaries (§5.11 `timezone`).
 */

export interface AdminDashboardPeriod {
  label: { from: string | null; to: string | null };
  bounds: AdminPeriod;
}

/**
 * Resolves the optional reporting window. Unspecified bounds stay null
 * (all-time), each side defaults independently so `?from=...` alone means
 * "from that day onward"; calendar validity and `from <= to` are enforced
 * here with the same error shape as the operator dashboard (§5.8).
 */
export const resolveAdminPeriod = (from?: string, to?: string): AdminDashboardPeriod => {
  let fromStart: Date | null = null;
  if (from) {
    fromStart = parseDhakaDate(from);
    if (!fromStart) {
      throw periodValidationError('from', 'from must be a real calendar date (YYYY-MM-DD).');
    }
  }

  let toStart: Date | null = null;
  if (to) {
    toStart = parseDhakaDate(to);
    if (!toStart) {
      throw periodValidationError('to', 'to must be a real calendar date (YYYY-MM-DD).');
    }
  }

  if (fromStart && toStart && fromStart.getTime() > toStart.getTime()) {
    throw periodValidationError('from', 'from must not be after to.');
  }

  return {
    label: {
      from: fromStart ? dhakaDateString(fromStart) : null,
      to: toStart ? dhakaDateString(toStart) : null,
    },
    bounds: {
      from: fromStart,
      to: toStart ? new Date(toStart.getTime() + DAY_MS - 1) : null,
    },
  };
};

const countAccounts = async (where: Array<{ field: string; value: string }>): Promise<number> => {
  const auth = getAuth();
  const ctx = await auth.$context;
  return ctx.adapter.count({ model: 'user', where });
};

export const zeroFilledStatusCounts = (rows: ParcelStatusCount[]): ParcelStatusCount[] => {
  const counts = new Map(rows.map((row) => [row.status, row.count]));
  return Object.values(PARCEL_STATUSES).map((status) => ({
    status,
    count: counts.get(status) ?? 0,
  }));
};

export interface AdminDashboardResponse {
  period: { from: string | null; to: string | null; timezone: 'Asia/Dhaka' };
  totals: {
    customers: number;
    operators: number;
    branches: number;
    activeBranches: number;
    parcels: number;
    inTransit: number;
    delivered: number;
    failedDeliveries: number;
    successfulPrepaidPayments: number;
    prepaidRevenuePoisha: number;
    pendingPrepaid: number;
    failedPayments: number;
    codCollectedPoisha: number;
  };
  breakdowns: {
    parcelsByStatus: ParcelStatusCount[];
    codByBranch: Array<{ branch: AdminBranchRef | null; count: number; amountPoisha: number }>;
    failedByReason: FailureReasonCount[];
    paymentsByOutcome: PaymentOutcomeCount[];
  };
}

const enrichCodTotals = async (
  totals: BranchCodTotal[],
): Promise<Array<{ branch: AdminBranchRef | null; count: number; amountPoisha: number }>> => {
  if (totals.length === 0) return [];
  const repo = getAdminRepo();
  const branchIds = [...new Set(totals.map((row) => row.branchId).filter(Boolean))];
  const branches = await Promise.all(branchIds.map((id) => repo.getBranch(id)));
  const byId = new Map(
    branchIds.map((id, index) => {
      const record = branches[index];
      return [
        id,
        record
          ? { id: record.id, branchCode: record.branchCode, name: record.name, district: record.district }
          : null,
      ] as const;
    }),
  );
  return totals.map((row) => ({
    branch: byId.get(row.branchId) ?? null,
    count: row.count,
    amountPoisha: row.amountPoisha,
  }));
};

const getAdminDashboard = async (input: {
  from?: string;
  to?: string;
}): Promise<AdminDashboardResponse> => {
  const { label, bounds } = resolveAdminPeriod(input.from, input.to);
  const repo = getAdminRepo();

  const [
    customers,
    operators,
    branches,
    activeBranches,
    parcels,
    parcelsByStatus,
    failedByReason,
    paymentsByOutcome,
    successfulPrepaidPayments,
    prepaidRevenuePoisha,
    codCollectedPoisha,
    pendingPrepaid,
    failedPayments,
    codTotals,
  ] = await Promise.all([
    countAccounts([{ field: 'role', value: USER_ROLES.CUSTOMER }]),
    countAccounts([{ field: 'role', value: USER_ROLES.OPERATOR }]),
    repo.countBranches(),
    repo.countBranches('ACTIVE'),
    repo.countParcels(bounds),
    repo.countParcelsByStatus(bounds),
    repo.countFailedDeliveriesByReason(bounds),
    repo.paymentsByOutcome(bounds),
    repo.countPaidPrepaid(bounds),
    repo.sumPrepaidRevenue(bounds),
    repo.sumCodCollected(bounds),
    repo.countPendingPrepaid(bounds),
    repo.countFailedPrepaid(bounds),
    repo.codTotalsByBranch(bounds),
  ]);

  const filledStatuses = zeroFilledStatusCounts(parcelsByStatus);
  const statusCount = (status: ParcelStatus): number =>
    filledStatuses.find((row) => row.status === status)?.count ?? 0;

  // COD-by-branch rows carry branch ids — resolve names in one bounded pass
  // (at most one lookup per distinct branch that collected COD in range).
  const codByBranch = await enrichCodTotals(codTotals);

  return {
    period: { from: label.from, to: label.to, timezone: 'Asia/Dhaka' },
    totals: {
      customers,
      operators,
      branches,
      activeBranches,
      parcels,
      inTransit: statusCount('IN_TRANSIT'),
      delivered: statusCount('DELIVERED'),
      failedDeliveries: statusCount('DELIVERY_FAILED'),
      successfulPrepaidPayments,
      prepaidRevenuePoisha,
      pendingPrepaid,
      failedPayments,
      codCollectedPoisha,
    },
    breakdowns: {
      parcelsByStatus: filledStatuses,
      codByBranch,
      failedByReason,
      paymentsByOutcome,
    },
  };
};

// ---------------------------------------------------------------------------
// Branches (ADM-02)
// ---------------------------------------------------------------------------

const listBranches = async (params: AdminBranchListParams) => {
  const { items, total } = await getAdminRepo().listBranches(params);
  return {
    items,
    meta: {
      page: params.page,
      limit: params.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.limit)),
    },
  };
};

const createBranch = async (input: AdminBranchInput): Promise<AdminBranchRecord> =>
  // Duplicate branch codes surface here as 409 CONFLICT (repo maps E11000).
  getAdminRepo().createBranch(input);

const getBranchDetail = async (id: string) => {
  const repo = getAdminRepo();
  const branch = await repo.getBranch(id);
  if (!branch) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Branch not found.');
  }

  const [parcelStats, operators] = await Promise.all([
    repo.aggregateBranchParcels(id),
    countAccounts([
      { field: 'role', value: USER_ROLES.OPERATOR },
      { field: 'branchId', value: id },
    ]),
  ]);

  return {
    branch,
    stats: {
      operators,
      parcels: {
        total: parcelStats.reduce((sum, row) => sum + row.count, 0),
        byStatus: zeroFilledStatusCounts(parcelStats),
      },
    },
  };
};

const updateBranch = async (id: string, patch: Partial<AdminBranchInput>): Promise<AdminBranchRecord> => {
  const updated = await getAdminRepo().updateBranch(id, patch);
  if (!updated) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Branch not found.');
  }
  return updated;
};

const setBranchStatus = async (
  id: string,
  status: AdminBranchRecord['status'],
): Promise<AdminBranchRecord> => {
  const updated = await getAdminRepo().setBranchStatus(id, status);
  if (!updated) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Branch not found.');
  }
  return updated;
};

// ---------------------------------------------------------------------------
// Parcels (ADM-05 — read-only inspection; no status writes exist here)
// ---------------------------------------------------------------------------

const listParcels = async (query: z.infer<typeof adminParcelListQuerySchema>) => {
  const [sortField, sortDir] = query.sort.split(':') as [
    AdminParcelListParams['sortField'],
    AdminParcelListParams['sortDir'],
  ];
  const params: AdminParcelListParams = {
    search: query.search,
    status: query.status,
    paymentStatus: query.paymentStatus,
    originBranchId: query.originBranchId,
    destinationBranchId: query.destinationBranchId,
    customerId: query.customerId,
    sortField,
    sortDir,
    page: query.page,
    limit: query.limit,
  };
  const { items, total } = await getAdminRepo().listParcels(params);
  return {
    items,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
};

const getParcelDetail = async (id: string): Promise<{
  parcel: AdminParcelRecord;
  timeline: Array<Omit<AdminTimelineRecord, 'occurredAt'> & { sequence: number; occurredAt: string }>;
  payments: AdminPaymentRecord[];
}> => {
  const repo = getAdminRepo();
  const parcel = await repo.getParcel(id);
  if (!parcel) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Parcel not found.');
  }

  const [timeline, payments] = await Promise.all([
    repo.listParcelTimeline(id),
    repo.listParcelPayments(id),
  ]);

  return {
    parcel,
    timeline: timeline.map((event, index) => ({
      ...event,
      sequence: index + 1,
      occurredAt: event.occurredAt.toISOString(),
    })),
    payments,
  };
};

// ---------------------------------------------------------------------------
// Payments (ADM-06 — strictly read-only; no mutation exists on this resource)
// ---------------------------------------------------------------------------

const listPayments = async (query: z.infer<typeof adminPaymentListQuerySchema>) => {
  const { label, bounds } = resolveAdminPeriod(query.from, query.to);
  const params: AdminPaymentListParams = {
    kind: query.kind,
    method: query.method,
    status: query.status,
    branchId: query.branchId,
    period: bounds,
    page: query.page,
    limit: query.limit,
  };
  const { items, total } = await getAdminRepo().listPayments(params);
  return {
    items,
    period: label,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
};

const getPaymentDetail = async (id: string) => {
  const repo = getAdminRepo();
  const payment = await repo.getPayment(id);
  if (!payment) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Payment not found.');
  }
  const events = await repo.listPaymentEvents(id);
  return { payment, events };
};

export const adminService = {
  getAdminDashboard,
  listBranches,
  createBranch,
  getBranchDetail,
  updateBranch,
  setBranchStatus,
  listParcels,
  getParcelDetail,
  listPayments,
  getPaymentDetail,
};

export { setAdminRepoForTesting };
