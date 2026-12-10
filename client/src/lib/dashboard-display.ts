import type { ParcelSummaryItem } from "./parcel-display.ts";

/**
 * Customer dashboard payload — `GET /api/v1/parcels/dashboard`
 * (docs/api-design.md §5.19). The server owns the status grouping; this
 * module only validates the wire shape so a malformed response can never
 * render fabricated digits.
 */

export interface DashboardSummary {
  /** Every parcel the customer booked, including cancelled and failed. */
  total: number;
  /** BOOKED, RECEIVED_AT_ORIGIN and DELIVERY_FAILED (awaiting retry). */
  pending: number;
  /** IN_TRANSIT, RECEIVED_AT_DESTINATION and OUT_FOR_DELIVERY. */
  inTransit: number;
  delivered: number;
}

export interface DashboardData {
  summary: DashboardSummary;
  /** Newest first, capped server-side (currently 5). */
  recent: ParcelSummaryItem[];
}

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

const isSummary = (value: unknown): value is DashboardSummary => {
  if (typeof value !== "object" || value === null) return false;
  const summary = value as Record<string, unknown>;
  return (
    isCount(summary.total) &&
    isCount(summary.pending) &&
    isCount(summary.inTransit) &&
    isCount(summary.delivered)
  );
};

const isRecentItem = (value: unknown): value is ParcelSummaryItem => {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    typeof item.trackingId === "string" &&
    typeof item.status === "string" &&
    typeof item.paymentStatus === "string" &&
    typeof item.createdAt === "string"
  );
};

/**
 * Validates the dashboard payload before it reaches any component. Throws
 * on a malformed response — the caller renders the error state with retry
 * instead of guessing numbers.
 */
export const parseDashboardData = (payload: unknown): DashboardData => {
  if (typeof payload !== "object" || payload === null) {
    throw new Error("Dashboard response is not an object.");
  }
  const data = payload as Record<string, unknown>;
  if (!isSummary(data.summary)) {
    throw new Error("Dashboard response is missing valid summary counts.");
  }
  if (!Array.isArray(data.recent) || !data.recent.every(isRecentItem)) {
    throw new Error("Dashboard response is missing a valid recent list.");
  }
  return {
    summary: data.summary,
    recent: data.recent as ParcelSummaryItem[],
  };
};
