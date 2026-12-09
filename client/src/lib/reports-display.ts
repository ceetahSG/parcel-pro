/**
 * Pure display & query-building helpers for Stage 15 Admin Reports & Analytics.
 * Mirrors backend DTOs from `api/src/modules/reports/` and reuses formatting
 * primitives from `admin-display.ts` and `parcel-display.ts`.
 */

import { formatMoney, validateAdminDateRange, type AdminBranchRef, type AdminListMeta } from "./admin-display.ts";
import { PARCEL_STATUS_LABELS, PAYMENT_STATUS_LABELS } from "./parcel-display.ts";

export interface ReportsPeriod {
  from: string | null;
  to: string | null;
  timezone: "Asia/Dhaka";
}

export interface AnalyticsKpis {
  totalParcelsBooked: number;
  deliveredParcels: number;
  failedDeliveryParcels: number;
  cancelledParcels: number;
  inTransitParcels: number;
  totalDeliveryChargesPoisha: number;
  successfulPrepaidPayments: number;
  prepaidRevenuePoisha: number;
  totalCodCollectedPoisha: number;
  pendingPaymentAttempts: number;
  failedPaymentAttempts: number;
  deliverySuccessRate: number | null;
  deliveryOutcomeDenominator: number;
}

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

export interface BranchPerformanceRow {
  branch: {
    id: string;
    branchCode: string;
    name: string;
    district: string;
    status: string;
  };
  received: number;
  dispatched: number;
  delivered: number;
  failedDeliveries: number;
  currentlyAtBranch: number;
  deliverySuccessRate: number | null;
}

export interface AnalyticsDashboardData {
  period: ReportsPeriod;
  kpis: AnalyticsKpis;
  charts: {
    parcelsByStatus: Array<{ status: string; count: number }>;
    bookingsTrend: BookingsTrendPoint[];
    collectionsTrend: CollectionsTrendPoint[];
    branchComparison: BranchPerformanceRow[];
  };
}

export interface ParcelReportRow {
  id: string;
  trackingId: string;
  createdAt: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  deliveryFeePoisha: number;
  codProductAmountPoisha: number;
  totalDuePoisha: number;
  origin: AdminBranchRef | null;
  destination: AdminBranchRef | null;
}

export interface ParcelReportMeta extends AdminListMeta {
  period: { from: string | null; to: string | null };
  summary: {
    totalParcels: number;
    totalDeliveryChargesPoisha: number;
  };
}

export interface PaymentReportRow {
  id: string;
  parcelId: string;
  trackingId: string | null;
  kind: string;
  method: string;
  status: string;
  amountPoisha: number;
  amountDuePoisha: number;
  amountCollectedPoisha: number | null;
  currency: string;
  transactionId: string | null;
  bankTransactionId: string | null;
  refundReference: string | null;
  attemptNo: number;
  branch: AdminBranchRef | null;
  initiatedAt: string | null;
  paidAt: string | null;
  failedAt: string | null;
  collectedAt: string | null;
  createdAt: string;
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

export interface PaymentReportMeta extends AdminListMeta {
  period: { from: string | null; to: string | null };
  summary: PaymentReportSummary;
}

export const REPORTS_PAGE_SIZE = 20;

const PAYMENT_KINDS = new Set(["PREPAID", "COD"]);
const PAYMENT_METHODS = new Set(["SSLCOMMERZ", "CASH"]);
const PAYMENT_STATUSES = new Set([
  "INITIATED",
  "PENDING",
  "PAID",
  "FAILED",
  "CANCELLED",
  "REFUND_PENDING",
  "REFUNDED",
]);
const PARCEL_SORTS = new Set([
  "createdAt:desc",
  "createdAt:asc",
  "trackingId:asc",
  "trackingId:desc",
]);

const VALID_PARCEL_STATUSES = new Set<string>(Object.keys(PARCEL_STATUS_LABELS));
// Parcel payment statuses (UNPAID/PENDING/PAID/REFUND_PENDING/REFUNDED) —
// keys of PAYMENT_STATUS_LABELS in parcel-display.ts.
const VALID_PARCEL_PAYMENT_STATUSES = new Set<string>(Object.keys(PAYMENT_STATUS_LABELS));

const pickPositiveInt = (raw: string | undefined, fallback: number): number => {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : fallback;
};

const pickObjectId = (raw: string | undefined): string | undefined => {
  const trimmed = raw?.trim();
  return trimmed && /^[a-f0-9]{24}$/i.test(trimmed) ? trimmed : undefined;
};

const pickDateRange = (rawFrom: string | undefined, rawTo: string | undefined) => {
  const from = rawFrom && /^\d{4}-\d{2}-\d{2}$/.test(rawFrom.trim()) ? rawFrom.trim() : undefined;
  const to = rawTo && /^\d{4}-\d{2}-\d{2}$/.test(rawTo.trim()) ? rawTo.trim() : undefined;
  if (validateAdminDateRange(from, to)) {
    return { from: undefined, to: undefined };
  }
  return { from, to };
};

export interface ParcelReportSearchState {
  from?: string;
  to?: string;
  status?: string;
  paymentMethod?: string;
  paymentStatus?: string;
  originBranchId?: string;
  destinationBranchId?: string;
  search?: string;
  sort: string;
  page: number;
}

export function parseParcelReportSearchParams(
  raw: Record<string, string | undefined>,
): ParcelReportSearchState {
  const { from, to } = pickDateRange(raw.from, raw.to);
  return {
    from,
    to,
    status: raw.status && VALID_PARCEL_STATUSES.has(raw.status) ? raw.status : undefined,
    paymentMethod:
      raw.paymentMethod && PAYMENT_KINDS.has(raw.paymentMethod) ? raw.paymentMethod : undefined,
    paymentStatus:
      raw.paymentStatus && VALID_PARCEL_PAYMENT_STATUSES.has(raw.paymentStatus)
        ? raw.paymentStatus
        : undefined,
    originBranchId: pickObjectId(raw.originBranchId),
    destinationBranchId: pickObjectId(raw.destinationBranchId),
    search: raw.search?.trim() || undefined,
    sort: raw.sort && PARCEL_SORTS.has(raw.sort) ? raw.sort : "createdAt:desc",
    page: pickPositiveInt(raw.page, 1),
  };
}

export function buildParcelReportApiQuery(
  state: ParcelReportSearchState,
  options: { includePagination?: boolean } = {},
): string {
  const params = new URLSearchParams();
  if (state.from) params.set("from", state.from);
  if (state.to) params.set("to", state.to);
  if (state.status) params.set("status", state.status);
  if (state.paymentMethod) params.set("paymentMethod", state.paymentMethod);
  if (state.paymentStatus) params.set("paymentStatus", state.paymentStatus);
  if (state.originBranchId) params.set("originBranchId", state.originBranchId);
  if (state.destinationBranchId) params.set("destinationBranchId", state.destinationBranchId);
  if (state.search) params.set("search", state.search);
  if (state.sort && state.sort !== "createdAt:desc") params.set("sort", state.sort);

  if (options.includePagination !== false) {
    params.set("page", String(state.page));
    params.set("limit", String(REPORTS_PAGE_SIZE));
  }

  return params.toString();
}

export interface PaymentReportSearchState {
  from?: string;
  to?: string;
  kind?: string;
  method?: string;
  status?: string;
  branchId?: string;
  search?: string;
  page: number;
}

export function parsePaymentReportSearchParams(
  raw: Record<string, string | undefined>,
): PaymentReportSearchState {
  const { from, to } = pickDateRange(raw.from, raw.to);
  return {
    from,
    to,
    kind: raw.kind && PAYMENT_KINDS.has(raw.kind) ? raw.kind : undefined,
    method: raw.method && PAYMENT_METHODS.has(raw.method) ? raw.method : undefined,
    status: raw.status && PAYMENT_STATUSES.has(raw.status) ? raw.status : undefined,
    branchId: pickObjectId(raw.branchId),
    search: raw.search?.trim() || undefined,
    page: pickPositiveInt(raw.page, 1),
  };
}

export function buildPaymentReportApiQuery(
  state: PaymentReportSearchState,
  options: { includePagination?: boolean } = {},
): string {
  const params = new URLSearchParams();
  if (state.from) params.set("from", state.from);
  if (state.to) params.set("to", state.to);
  if (state.kind) params.set("kind", state.kind);
  if (state.method) params.set("method", state.method);
  if (state.status) params.set("status", state.status);
  if (state.branchId) params.set("branchId", state.branchId);
  if (state.search) params.set("search", state.search);

  if (options.includePagination !== false) {
    params.set("page", String(state.page));
    params.set("limit", String(REPORTS_PAGE_SIZE));
  }

  return params.toString();
}

export function formatSuccessRate(rate: number | null): string {
  if (rate === null || !Number.isFinite(rate)) {
    return "—";
  }
  return `${rate.toFixed(1)}%`;
}

export function formatShortBdt(poisha: number): string {
  if (poisha >= 10_000_000) {
    return `৳${(poisha / 10_000_000).toFixed(1)}L`;
  }
  if (poisha >= 100_000) {
    return `৳${(poisha / 100_000).toFixed(1)}k`;
  }
  // Whole taka: compact without trailing ".00" (charts/tables stay narrow);
  // fractional taka keeps the exact two-decimal money format.
  if (poisha % 100 === 0) {
    return `৳${poisha / 100}`;
  }
  return formatMoney(poisha);
}
