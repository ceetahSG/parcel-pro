/**
 * Pure display helpers for the admin console (Stage 14). Mirrors the
 * verified API DTOs from api/src/modules/admin/admin.repo.ts and
 * api/src/modules/user/user.service.ts (docs/api-design.md §3.5,
 * §5.11–§5.15) — no fetching here, so every function is unit-testable
 * with `node --test`.
 *
 * The server is the enforcement boundary: these helpers only label,
 * sanitise and navigate what the API returns. Filter values are collapsed
 * to known enums before they reach the wire, so a hand-edited URL can
 * never produce a 400 from the API — but nothing here ever *decides* what
 * an admin may do.
 */

import { PARCEL_STATUS_LABELS } from "./parcel-display.ts";

// ---------------------------------------------------------------------------
// API DTO mirrors (client-side view of the documented envelopes)
// ---------------------------------------------------------------------------

/** `meta` envelope of every admin list response. */
export interface AdminListMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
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

export interface AdminBranchListItem {
  id: string;
  branchCode: string;
  name: string;
  addressLine: string;
  district: string;
  area: string;
  phone: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

/** `GET /api/v1/admin/branches/:id` data. */
export interface AdminBranchDetail {
  branch: AdminBranchListItem;
  stats: {
    operators: number;
    parcels: {
      total: number;
      byStatus: Array<{ status: string; count: number }>;
    };
  };
}

/** Branch create/edit body (mirrors createBranchSchema — all fields required on create). */
export interface AdminBranchInput {
  branchCode: string;
  name: string;
  addressLine: string;
  district: string;
  area: string;
  phone: string;
}

export interface AdminParty {
  name: string;
  phone: string;
  addressLine: string;
  area: string;
  district: string;
  division: string;
}

/** `GET /api/v1/admin/parcels` item (AdminParcelRecord, dates as ISO strings). */
export interface AdminParcelListItem {
  id: string;
  trackingId: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  weightGrams: number;
  billableWeightKg: number;
  deliveryFeePoisha: number;
  codProductAmountPoisha: number;
  totalDuePoisha: number;
  declaredValuePoisha: number | null;
  category: string | null;
  description: string;
  deliveryAttempts: number;
  lastFailureReason: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  sender: AdminParty;
  receiver: AdminParty;
  customer: AdminUserRef | null;
  origin: AdminBranchRef | null;
  destination: AdminBranchRef | null;
  currentBranch: AdminBranchRef | null;
  statusUpdatedAt: string;
  createdAt: string;
}

/** One append-only tracking-history row (read-only for admins). */
export interface AdminTimelineItem {
  id: string;
  eventType: string;
  fromStatus: string | null;
  toStatus: string;
  /** UTC instant (ISO) — rendered in Asia/Dhaka. */
  occurredAt: string;
  attemptNo: number | null;
  failureReason: string | null;
  branch: { name: string; area: string; district: string } | null;
  actorRole: string | null;
  note: string | null;
}

/** `GET /api/v1/admin/parcels/:id` data. */
export interface AdminParcelDetail {
  parcel: AdminParcelListItem;
  timeline: AdminTimelineItem[];
  payments: AdminPaymentListItem[];
}

/** Safe payment row — gateway credentials are never returned by the API. */
export interface AdminPaymentListItem {
  id: string;
  parcelId: string;
  kind: string;
  method: string;
  status: string;
  amountPoisha: number;
  amountDuePoisha: number;
  amountCollectedPoisha: number | null;
  currency: string;
  transactionId: string | null;
  attemptNo: number;
  initiatedAt: string | null;
  paidAt: string | null;
  failedAt: string | null;
  cancelledAt: string | null;
  collectedAt: string | null;
  failureReason: string | null;
  refund: {
    status: string;
    reference: string | null;
    amountPoisha: number;
    processedAt: string | null;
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
  parcel: {
    id: string;
    trackingId: string;
    status: string;
    paymentStatus: string;
  } | null;
  customer: AdminUserRef | null;
  branch: AdminBranchRef | null;
  collectedBy: AdminUserRef | null;
  createdAt: string;
}

/** Gateway verification history row — payload never included. */
export interface AdminPaymentEventItem {
  id: string;
  provider: string;
  eventType: string;
  signatureValid: boolean;
  processingStatus: string;
  result: string | null;
  error: string | null;
  receivedAt: string;
  processedAt: string | null;
}

/** `GET /api/v1/admin/payments/:id` data. */
export interface AdminPaymentDetail {
  payment: AdminPaymentListItem;
  events: AdminPaymentEventItem[];
}

/** `GET /api/v1/admin/dashboard` data (§5.11). */
export interface AdminDashboardData {
  period: { from: string | null; to: string | null; timezone: string };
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
    parcelsByStatus: Array<{ status: string; count: number }>;
    codByBranch: Array<{
      branch: {
        id: string;
        name: string;
        branchCode?: string;
        district?: string;
      } | null;
      count: number;
      amountPoisha: number;
    }>;
    failedByReason: Array<{ reason: string | null; count: number }>;
    paymentsByOutcome: Array<{
      status: string;
      count: number;
      amountPoisha: number;
    }>;
  };
}

/** `GET /api/v1/admin/users` / `/operators` item (AdminUserDto). */
export interface AdminUserListItem {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  role: string;
  phone: string | null;
  employeeId: string | null;
  branchId: string | null;
  accountStatus: string;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
  statusReason: string | null;
  statusChangedAt: string | null;
  statusChangedByUserId: string | null;
}

// ---------------------------------------------------------------------------
// Filter option lists (mirrors of the documented enums)
// ---------------------------------------------------------------------------

export const ADMIN_BRANCH_STATUS_VALUES = ["ACTIVE", "INACTIVE"] as const;

export const ADMIN_ROLE_VALUES = ["CUSTOMER", "OPERATOR", "ADMIN"] as const;

export const ADMIN_ACCOUNT_STATUS_VALUES = [
  "ACTIVE",
  "SUSPENDED",
  "DEACTIVATED",
] as const;

/** `payments.kind` (§1.3) — also the parcel's paymentMethod. */
export const ADMIN_PAYMENT_KIND_VALUES = ["PREPAID", "COD"] as const;

/** `payments.method` (§1.3). */
export const ADMIN_PAYMENT_METHOD_VALUES = ["SSLCOMMERZ", "CASH"] as const;

/** `payments.status` (§1.3). */
export const ADMIN_PAYMENT_STATUS_VALUES = [
  "INITIATED",
  "PENDING",
  "PAID",
  "FAILED",
  "CANCELLED",
  "REFUND_PENDING",
  "REFUNDED",
] as const;

/** Parcel payment statuses (`parcels.paymentStatus`, database-design §5.3). */
export const ADMIN_PARCEL_PAYMENT_STATUS_VALUES = [
  "UNPAID",
  "PENDING",
  "PAID",
  "REFUND_PENDING",
  "REFUNDED",
] as const;

const includesValue = (
  values: readonly string[],
  candidate: string | undefined,
): string | undefined =>
  candidate && values.includes(candidate) ? candidate : undefined;

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

export const BRANCH_STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Active",
  INACTIVE: "Inactive",
};

export const PAYMENT_KIND_LABELS: Record<string, string> = {
  PREPAID: "Prepaid",
  COD: "Cash on delivery",
};

export const PAYMENT_METHOD_NAMES: Record<string, string> = {
  SSLCOMMERZ: "SSLCOMMERZ gateway",
  CASH: "Cash at counter",
};

export const ACCOUNT_STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Active",
  SUSPENDED: "Suspended",
  DEACTIVATED: "Deactivated",
};

const humanize = (value: string | null | undefined): string =>
  value
    ? value
        .replace(/_/g, " ")
        .toLowerCase()
        .replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
    : "Unknown";

export const branchStatusLabel = (status: string | null | undefined): string =>
  (status && BRANCH_STATUS_LABELS[status]) ?? humanize(status);

export const paymentKindLabel = (kind: string): string =>
  PAYMENT_KIND_LABELS[kind] ?? humanize(kind);

export const paymentMethodName = (method: string): string =>
  PAYMENT_METHOD_NAMES[method] ?? humanize(method);

/** Role labels come from `@/lib/auth-types` (single source of truth). */

export const accountStatusLabel = (status: string): string =>
  ACCOUNT_STATUS_LABELS[status] ?? humanize(status);

// ---------------------------------------------------------------------------
// Dashboard cards (labels only — icons live with the page)
// ---------------------------------------------------------------------------

export type AdminStatKey = keyof AdminDashboardData["totals"];

/** The five money/attempt totals (§5.11) — always read with the period. */
export type AdminMoneyKey =
  | "successfulPrepaidPayments"
  | "prepaidRevenuePoisha"
  | "codCollectedPoisha"
  | "pendingPrepaid"
  | "failedPayments";

export interface AdminStatCard<K extends AdminStatKey = AdminStatKey> {
  key: K;
  label: string;
  hint: string;
}

/** The point-in-time cards (all-time counts) read first, then period money. */
export const ADMIN_STAT_CARDS: AdminStatCard[] = [
  {
    key: "customers",
    label: "Customers",
    hint: "Registered customer accounts",
  },
  {
    key: "operators",
    label: "Operators",
    hint: "Operator accounts (any branch)",
  },
  {
    key: "activeBranches",
    label: "Active branches",
    hint: "Branches accepting work",
  },
  {
    key: "parcels",
    label: "Parcels",
    hint: "Parcels booked in the selected period",
  },
  { key: "inTransit", label: "In transit", hint: "Currently in transit" },
  { key: "delivered", label: "Delivered", hint: "Delivered in the period" },
  {
    key: "failedDeliveries",
    label: "Failed deliveries",
    hint: "Awaiting a retry",
  },
];

/** Money + attempt cards — always read with the period label next to them. */
export const ADMIN_MONEY_CARDS: AdminStatCard<AdminMoneyKey>[] = [
  {
    key: "successfulPrepaidPayments",
    label: "Successful prepaid",
    hint: "Prepaid payments that settled",
  },
  {
    key: "prepaidRevenuePoisha",
    label: "Prepaid revenue",
    hint: "Sum of settled prepaid amounts",
  },
  {
    key: "codCollectedPoisha",
    label: "COD collected",
    hint: "Cash collected at counters",
  },
  {
    key: "pendingPrepaid",
    label: "Pending payments",
    hint: "Initiated or awaiting confirmation",
  },
  {
    key: "failedPayments",
    label: "Failed payments",
    hint: "Gateway-reported failures",
  },
];

// ---------------------------------------------------------------------------
// Date range (Asia/Dhaka calendar dates, §5.11)
// ---------------------------------------------------------------------------

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * True when the string is a real calendar date shaped like YYYY-MM-DD —
 * the same shape the API requires, plus month/day validity so a doomed
 * value ("2026-13-45") is caught before it reaches the wire.
 */
export const isCalendarDate = (value: string): boolean => {
  if (!CALENDAR_DATE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

/**
 * Client-side mirror of the API's range rule (`from <= to`, both optional).
 * Returns an error message for the UI, or null when the range is usable —
 * the API re-validates, this only stops a doomed request early.
 */
export const validateAdminDateRange = (
  from: string | undefined,
  to: string | undefined,
): string | null => {
  if (from && !isCalendarDate(from)) {
    return "Start date must be a calendar date (YYYY-MM-DD).";
  }
  if (to && !isCalendarDate(to)) {
    return "End date must be a calendar date (YYYY-MM-DD).";
  }
  if (from && to && from > to) {
    return "Start date must be on or before the end date.";
  }
  return null;
};

// ---------------------------------------------------------------------------
// URL ↔ query helpers (URL is the source of truth for every list)
// ---------------------------------------------------------------------------

export const ADMIN_LIST_PAGE_SIZE = 20;

const parsePage = (read: (name: string) => string | undefined): number => {
  const raw = Number.parseInt(read("page") ?? "", 10);
  return Number.isFinite(raw) && raw > 1 ? raw : 1;
};

const trimmed = (value: string | undefined): string | undefined => {
  const value_ = value?.trim();
  return value_ ? value_ : undefined;
};

/** Branch list: search + status + page (§3.5 branch management). */
export const parseAdminBranchesParams = (
  read: (name: string) => string | undefined,
): { search?: string; status?: string; page: number } => {
  const search = trimmed(read("search"));
  const status = includesValue(ADMIN_BRANCH_STATUS_VALUES, read("status"));
  const page = parsePage(read);
  return { ...(search ? { search } : {}), ...(status ? { status } : {}), page };
};

export const buildAdminBranchesQuery = (query: {
  search?: string;
  status?: string;
  page?: number;
}): string => {
  const params = new URLSearchParams({ limit: String(ADMIN_LIST_PAGE_SIZE) });
  const search = trimmed(query.search);
  if (search) params.set("search", search);
  if (query.status && includesValue(ADMIN_BRANCH_STATUS_VALUES, query.status)) {
    params.set("status", query.status);
  }
  if (query.page && query.page > 1) params.set("page", String(query.page));
  return `?${params.toString()}`;
};

export const buildAdminBranchesHref = (
  pathname: string,
  query: { search?: string; status?: string; page?: number } = {},
): string => {
  const params = new URLSearchParams();
  const search = trimmed(query.search);
  if (search) params.set("search", search);
  if (query.status && includesValue(ADMIN_BRANCH_STATUS_VALUES, query.status)) {
    params.set("status", query.status);
  }
  if (query.page && query.page > 1) params.set("page", String(query.page));
  const queryString = params.toString();
  return queryString ? `${pathname}?${queryString}` : pathname;
};

/** Parcels list: tracking search + §3.5 filters + sort + page. */
export interface AdminParcelsParams {
  search?: string;
  status?: string;
  paymentStatus?: string;
  originBranchId?: string;
  destinationBranchId?: string;
  customerId?: string;
  sort: string;
  page: number;
}

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;

/** Only a well-formed ObjectId reaches the wire (the API rejects others). */
const objectId = (value: string | undefined): string | undefined =>
  value && OBJECT_ID.test(value) ? value : undefined;

const parseSort = (value: string | undefined): string =>
  value &&
  [
    "createdAt:desc",
    "createdAt:asc",
    "trackingId:asc",
    "trackingId:desc",
  ].includes(value)
    ? value
    : "createdAt:desc";

export const parseAdminParcelsParams = (
  read: (name: string) => string | undefined,
): AdminParcelsParams => {
  const search = trimmed(read("search"));
  const status = read("status");
  const paymentStatus = includesValue(
    ADMIN_PARCEL_PAYMENT_STATUS_VALUES,
    read("paymentStatus"),
  );
  const originBranchId = objectId(read("origin"));
  const destinationBranchId = objectId(read("destination"));
  const customerId = objectId(read("customer"));
  return {
    ...(search ? { search } : {}),
    ...(status && status in PARCEL_STATUS_LABELS ? { status } : {}),
    ...(paymentStatus ? { paymentStatus } : {}),
    ...(originBranchId ? { originBranchId } : {}),
    ...(destinationBranchId ? { destinationBranchId } : {}),
    ...(customerId ? { customerId } : {}),
    sort: parseSort(read("sort")),
    page: parsePage(read),
  };
};

export const buildAdminParcelsQuery = (query: AdminParcelsParams): string => {
  const params = new URLSearchParams({
    limit: String(ADMIN_LIST_PAGE_SIZE),
    sort: parseSort(query.sort),
  });
  const search = trimmed(query.search);
  if (search) params.set("search", search);
  if (query.status && query.status in PARCEL_STATUS_LABELS) {
    params.set("status", query.status);
  }
  if (
    query.paymentStatus &&
    includesValue(ADMIN_PARCEL_PAYMENT_STATUS_VALUES, query.paymentStatus)
  ) {
    params.set("paymentStatus", query.paymentStatus);
  }
  const origin = objectId(query.originBranchId);
  if (origin) params.set("originBranchId", origin);
  const destination = objectId(query.destinationBranchId);
  if (destination) params.set("destinationBranchId", destination);
  const customer = objectId(query.customerId);
  if (customer) params.set("customerId", customer);
  if (query.page && query.page > 1) params.set("page", String(query.page));
  return `?${params.toString()}`;
};

export const buildAdminParcelsHref = (
  pathname: string,
  query: Partial<AdminParcelsParams> = {},
): string => {
  const params = new URLSearchParams();
  const search = trimmed(query.search);
  if (search) params.set("search", search);
  if (query.status && query.status in PARCEL_STATUS_LABELS) {
    params.set("status", query.status);
  }
  if (
    query.paymentStatus &&
    includesValue(ADMIN_PARCEL_PAYMENT_STATUS_VALUES, query.paymentStatus)
  ) {
    params.set("paymentStatus", query.paymentStatus);
  }
  const origin = objectId(query.originBranchId);
  if (origin) params.set("origin", origin);
  const destination = objectId(query.destinationBranchId);
  if (destination) params.set("destination", destination);
  const customer = objectId(query.customerId);
  if (customer) params.set("customer", customer);
  if (query.sort && parseSort(query.sort) !== "createdAt:desc") {
    params.set("sort", query.sort);
  }
  if (query.page && query.page > 1) params.set("page", String(query.page));
  const queryString = params.toString();
  return queryString ? `${pathname}?${queryString}` : pathname;
};

/** Payments list: kind/method/status/branch/date range + page (§5.15). */
export interface AdminPaymentsParams {
  kind?: string;
  method?: string;
  status?: string;
  branchId?: string;
  from?: string;
  to?: string;
  page: number;
}

export const parseAdminPaymentsParams = (
  read: (name: string) => string | undefined,
): AdminPaymentsParams => {
  const kind = includesValue(ADMIN_PAYMENT_KIND_VALUES, read("kind"));
  const method = includesValue(ADMIN_PAYMENT_METHOD_VALUES, read("method"));
  const status = includesValue(ADMIN_PAYMENT_STATUS_VALUES, read("status"));
  const branchId = objectId(read("branchId"));
  const from = read("from");
  const to = read("to");
  // An invalid range never reaches the API: it collapses to the default
  // (all-time) so a hand-edited URL still renders instead of erroring.
  const rangeUsable =
    validateAdminDateRange(
      from && isCalendarDate(from) ? from : undefined,
      to && isCalendarDate(to) ? to : undefined,
    ) === null;
  return {
    ...(kind ? { kind } : {}),
    ...(method ? { method } : {}),
    ...(status ? { status } : {}),
    ...(branchId ? { branchId } : {}),
    ...(rangeUsable && from && isCalendarDate(from) ? { from } : {}),
    ...(rangeUsable && to && isCalendarDate(to) ? { to } : {}),
    page: parsePage(read),
  };
};

export const buildAdminPaymentsQuery = (query: AdminPaymentsParams): string => {
  const params = new URLSearchParams({ limit: String(ADMIN_LIST_PAGE_SIZE) });
  if (query.kind && includesValue(ADMIN_PAYMENT_KIND_VALUES, query.kind)) {
    params.set("kind", query.kind);
  }
  if (
    query.method &&
    includesValue(ADMIN_PAYMENT_METHOD_VALUES, query.method)
  ) {
    params.set("method", query.method);
  }
  if (
    query.status &&
    includesValue(ADMIN_PAYMENT_STATUS_VALUES, query.status)
  ) {
    params.set("status", query.status);
  }
  const branch = objectId(query.branchId);
  if (branch) params.set("branchId", branch);
  if (query.from && isCalendarDate(query.from)) params.set("from", query.from);
  if (query.to && isCalendarDate(query.to)) params.set("to", query.to);
  if (query.page && query.page > 1) params.set("page", String(query.page));
  return `?${params.toString()}`;
};

export const buildAdminPaymentsHref = (
  pathname: string,
  query: Partial<AdminPaymentsParams> = {},
): string => {
  const params = new URLSearchParams();
  if (query.kind && includesValue(ADMIN_PAYMENT_KIND_VALUES, query.kind)) {
    params.set("kind", query.kind);
  }
  if (
    query.method &&
    includesValue(ADMIN_PAYMENT_METHOD_VALUES, query.method)
  ) {
    params.set("method", query.method);
  }
  if (
    query.status &&
    includesValue(ADMIN_PAYMENT_STATUS_VALUES, query.status)
  ) {
    params.set("status", query.status);
  }
  const branch = objectId(query.branchId);
  if (branch) params.set("branchId", branch);
  if (query.from && isCalendarDate(query.from)) params.set("from", query.from);
  if (query.to && isCalendarDate(query.to)) params.set("to", query.to);
  if (query.page && query.page > 1) params.set("page", String(query.page));
  const queryString = params.toString();
  return queryString ? `${pathname}?${queryString}` : pathname;
};

/** Users list (customers / operators / admins): role + status + search + page. */
export interface AdminUsersParams {
  role?: string;
  accountStatus?: string;
  search?: string;
  page: number;
}

export const parseAdminUsersParams = (
  read: (name: string) => string | undefined,
): AdminUsersParams => {
  const role = includesValue(ADMIN_ROLE_VALUES, read("role"));
  const accountStatus = includesValue(
    ADMIN_ACCOUNT_STATUS_VALUES,
    read("status"),
  );
  const search = trimmed(read("search"));
  return {
    ...(role ? { role } : {}),
    ...(accountStatus ? { accountStatus } : {}),
    ...(search ? { search } : {}),
    page: parsePage(read),
  };
};

export const buildAdminUsersQuery = (query: AdminUsersParams): string => {
  const params = new URLSearchParams({ limit: String(ADMIN_LIST_PAGE_SIZE) });
  if (query.role && includesValue(ADMIN_ROLE_VALUES, query.role)) {
    params.set("role", query.role);
  }
  if (
    query.accountStatus &&
    includesValue(ADMIN_ACCOUNT_STATUS_VALUES, query.accountStatus)
  ) {
    params.set("accountStatus", query.accountStatus);
  }
  const search = trimmed(query.search);
  if (search) params.set("search", search);
  if (query.page && query.page > 1) params.set("page", String(query.page));
  return `?${params.toString()}`;
};

export const buildAdminUsersHref = (
  pathname: string,
  query: Partial<AdminUsersParams> = {},
): string => {
  const params = new URLSearchParams();
  if (query.role && includesValue(ADMIN_ROLE_VALUES, query.role)) {
    params.set("role", query.role);
  }
  // URL-side name stays `status` (same as the branches list); the wire name
  // `accountStatus` is handled by buildAdminUsersQuery.
  if (
    query.accountStatus &&
    includesValue(ADMIN_ACCOUNT_STATUS_VALUES, query.accountStatus)
  ) {
    params.set("status", query.accountStatus);
  }
  const search = trimmed(query.search);
  if (search) params.set("search", search);
  if (query.page && query.page > 1) params.set("page", String(query.page));
  const queryString = params.toString();
  return queryString ? `${pathname}?${queryString}` : pathname;
};

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

/** Money for dashboard tiles: poisha → "৳1,234.00" (thousands-separated). */
export const formatMoney = (poisha: number): string => {
  if (!Number.isFinite(poisha)) return "—";
  const sign = poisha < 0 ? "-" : "";
  const abs = Math.abs(poisha);
  const taka = Math.floor(abs / 100);
  const remainder = String(abs % 100).padStart(2, "0");
  return `${sign}৳${taka.toLocaleString("en-US")}.${remainder}`;
};

/** Short label for a period echoed by the dashboard ("All time" when unbounded). */
export const periodLabel = (period: {
  from: string | null;
  to: string | null;
}): string => {
  if (!period.from && !period.to) return "All time";
  if (period.from && period.to) {
    return period.from === period.to
      ? period.from
      : `${period.from} → ${period.to}`;
  }
  return period.from ? `Since ${period.from}` : `Until ${period.to}`;
};

/** Page summary line shared by every admin list ("Page 1 of 3 · 42 rows"). */
export const pageSummary = (meta: AdminListMeta, noun: string): string =>
  `Page ${meta.page} of ${meta.totalPages} · ${meta.total} ${noun}${meta.total === 1 ? "" : "s"}`;
