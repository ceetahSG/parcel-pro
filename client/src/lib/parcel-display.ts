/**
 * Pure display helpers for the customer parcel list, detail and tracking
 * timeline (Stage 11). Mirrors the verified API DTOs from
 * api/src/modules/parcel/parcel.service.ts — no fetching here, so every
 * function is unit-testable with `node --test`.
 */

// ---------------------------------------------------------------------------
// API DTO mirrors (client-side view of the documented envelopes)
// ---------------------------------------------------------------------------

/** `GET /api/v1/parcels` item — ParcelSummaryRow. */
export interface ParcelSummaryItem {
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

/** `meta` envelope of the list response. */
export interface ParcelListMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ParcelParty {
  name: string;
  phone: string;
  addressLine: string;
  area: string;
  district: string;
  division: string;
}

export interface ParcelBranchSummary {
  id: string;
  code: string;
  name: string;
  area: string;
  district: string;
}

/** `GET /api/v1/parcels/:id` — the rendered subset of ParcelDetailResponse. */
export interface ParcelDetail {
  id: string;
  trackingId: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  latestPayment: {
    id: string;
    status: string;
    amountPoisha: number;
    amountDuePoisha: number;
    currency: string;
    attemptNo: number;
    initiatedAt: string | null;
    paidAt: string | null;
    failedAt: string | null;
    cancelledAt: string | null;
    failureReason: string | null;
  } | null;
  sender: ParcelParty;
  receiver: ParcelParty;
  category: string | null;
  description: string;
  deliveryInstructions: string | null;
  weightGrams: number;
  billableWeightKg: number;
  declaredValuePoisha: number | null;
  deliveryFeePoisha: number;
  codProductAmountPoisha: number;
  totalDuePoisha: number;
  originBranch: ParcelBranchSummary | null;
  destinationBranch: ParcelBranchSummary | null;
  estimatedDeliveryDate: string | null;
  statusUpdatedAt: string;
  createdAt: string;
}

/** One event of `GET /api/v1/parcels/:id/tracking` (TrackingEventResponse). */
export interface TrackingEventItem {
  /** 1-based position, oldest first. */
  sequence: number;
  eventType: string;
  status: string;
  /** UTC instant (ISO 8601) — rendered in Asia/Dhaka. */
  occurredAt: string;
  branch: { name: string; area: string; district: string } | null;
  failureReason: string | null;
}

export interface TrackingTimeline {
  parcelId: string;
  trackingId: string;
  status: string;
  items: TrackingEventItem[];
}

// ---------------------------------------------------------------------------
// Labels and badge tones
// ---------------------------------------------------------------------------

export const PARCEL_STATUS_LABELS: Record<string, string> = {
  BOOKED: "Booked",
  RECEIVED_AT_ORIGIN: "Received at origin",
  IN_TRANSIT: "In transit",
  RECEIVED_AT_DESTINATION: "Received at destination",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERY_FAILED: "Delivery failed",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  UNPAID: "Unpaid",
  PENDING: "Payment pending",
  PAID: "Paid",
  REFUND_PENDING: "Refund pending",
  REFUNDED: "Refunded",
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  PREPAID: "Prepaid",
  COD: "Cash on delivery",
};

export const FAILURE_REASON_LABELS: Record<string, string> = {
  RECIPIENT_UNAVAILABLE: "Recipient unavailable",
  WRONG_ADDRESS: "Wrong address",
  RECIPIENT_REFUSED: "Recipient refused",
  PHONE_UNREACHABLE: "Phone unreachable",
  OTHER: "Other",
};

export type BadgeTone = "default" | "secondary" | "destructive" | "outline";

/** Words-only fallback so a future status still renders readably. */
const humanize = (value: string): string =>
  value
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());

export const parcelStatusLabel = (status: string): string =>
  PARCEL_STATUS_LABELS[status] ?? humanize(status);

export const paymentStatusLabel = (status: string): string =>
  PAYMENT_STATUS_LABELS[status] ?? humanize(status);

export const paymentMethodLabel = (method: string): string =>
  PAYMENT_METHOD_LABELS[method] ?? humanize(method);

export const failureReasonLabel = (reason: string): string =>
  FAILURE_REASON_LABELS[reason] ?? humanize(reason);

export const parcelStatusTone = (status: string): BadgeTone => {
  switch (status) {
    case "DELIVERED":
    case "IN_TRANSIT":
      return "default";
    case "DELIVERY_FAILED":
    case "CANCELLED":
      return "destructive";
    case "BOOKED":
    case "RECEIVED_AT_ORIGIN":
    case "RECEIVED_AT_DESTINATION":
    case "OUT_FOR_DELIVERY":
      return "secondary";
    default:
      return "outline";
  }
};

export const paymentStatusTone = (status: string): BadgeTone => {
  switch (status) {
    case "PAID":
      return "default";
    case "PENDING":
    case "REFUND_PENDING":
      return "secondary";
    default:
      return "outline";
  }
};

// ---------------------------------------------------------------------------
// Time — backend sends UTC, the UI shows Asia/Dhaka
// ---------------------------------------------------------------------------

const DHALKA_TIME_ZONE = "Asia/Dhaka";

const dateTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: DHALKA_TIME_ZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: DHALKA_TIME_ZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** en-GB renders "3:00 pm"; the UI shows the meridiem uppercased. */
const withAmPm = (value: string): string =>
  value.replace(/\b(am|pm)\b/g, (match) => match.toUpperCase());

const parseInstant = (iso: string): Date | null => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** "6 Dec 2026, 3:00 PM" in Asia/Dhaka; null for an unparseable instant. */
export const formatDhakaDateTime = (iso: string): string | null => {
  const date = parseInstant(iso);
  return date ? withAmPm(dateTimeFormatter.format(date)) : null;
};

/** "7 Dec 2026" in Asia/Dhaka; null for an unparseable instant. */
export const formatDhakaDate = (iso: string): string | null => {
  const date = parseInstant(iso);
  return date ? dateFormatter.format(date) : null;
};

// ---------------------------------------------------------------------------
// Parcel list query building (URL ↔ API contract)
// ---------------------------------------------------------------------------

export const PARCELS_PAGE_SIZE = 10;

/**
 * Sanitises search params through a reader callback: a known status and a
 * positive integer page. Anything else collapses to the default so a
 * hand-edited URL can never produce a 400 from the API.
 */
export const parseParcelsSearchParams = (
  read: (name: string) => string | undefined,
): { page: number; status?: string } => {
  const rawPage = Number.parseInt(read("page") ?? "", 10);
  const page = Number.isFinite(rawPage) && rawPage > 1 ? rawPage : 1;

  const rawStatus = read("status");
  const status =
    rawStatus && rawStatus in PARCEL_STATUS_LABELS ? rawStatus : undefined;

  return status ? { page, status } : { page };
};

/** Query string for `GET /api/v1/parcels` (limit always explicit). */
export const buildParcelsQuery = (query: {
  page?: number;
  status?: string;
} = {}): string => {
  const params = new URLSearchParams({ limit: String(PARCELS_PAGE_SIZE) });
  if (query.status && query.status in PARCEL_STATUS_LABELS) {
    params.set("status", query.status);
  }
  if (query.page && query.page > 1) {
    params.set("page", String(query.page));
  }
  return `?${params.toString()}`;
};

/** Route href for a parcel's detail page. */
export const parcelDetailHref = (parcelId: string): string =>
  `/customer/parcels/${parcelId}`;

/**
 * Browser href for the parcel list (page + status only — `limit` is a wire
 * concern handled by `buildParcelsQuery`, it doesn't belong in the URL).
 */
export const buildParcelsHref = (
  pathname: string,
  query: { page?: number; status?: string } = {},
): string => {
  const params = new URLSearchParams();
  if (query.status && query.status in PARCEL_STATUS_LABELS) {
    params.set("status", query.status);
  }
  if (query.page && query.page > 1) {
    params.set("page", String(query.page));
  }
  const queryString = params.toString();
  return queryString ? `${pathname}?${queryString}` : pathname;
};
