import { ApiClientError } from "./api-client.ts";
import type { TrackingEventItem } from "./parcel-display.ts";

/**
 * Public tracking payload — `GET /api/v1/public/track/:trackingId`
 * (docs/api-design.md §5.20). Mirrors the server's allow-list projection:
 * nothing beyond these fields ever exists client-side, so private data
 * cannot leak into the DOM by accident.
 */

export interface PublicTrackingBranch {
  name: string;
  area: string;
  district: string;
}

export interface PublicTrackingEventItem {
  /** 1-based position, oldest first. */
  sequence: number;
  eventType: string;
  status: string;
  /** UTC instant (ISO 8601) — rendered in Asia/Dhaka. */
  occurredAt: string;
  branch: PublicTrackingBranch | null;
}

export interface PublicTrackingResult {
  trackingId: string;
  status: string;
  bookedAt: string;
  estimatedDeliveryDate: string | null;
  origin: { area: string; district: string } | null;
  destination: { area: string; district: string } | null;
  currentBranch: PublicTrackingBranch | null;
  history: PublicTrackingEventItem[];
}

/** The /track result states that depend on how the lookup failed. */
export type TrackLookupState = "invalid" | "not-found" | "rate-limited" | "error";

/**
 * Maps a failed lookup onto the page's result states. Anything that is not
 * a structured API error (offline, DNS, timeout) is a plain `error`.
 */
export const classifyTrackLookup = (error: unknown): TrackLookupState => {
  if (error instanceof ApiClientError) {
    if (error.status === 400) return "invalid";
    if (error.status === 404) return "not-found";
    if (error.status === 429) return "rate-limited";
  }
  return "error";
};

/**
 * Public events in the shared timeline component's shape. Failure reasons
 * are operator-side data (security-plan §6.1) and are always null here —
 * the component then renders the event without one.
 */
export const toPublicTimelineItems = (
  events: PublicTrackingEventItem[],
): TrackingEventItem[] =>
  events.map((event) => ({
    sequence: event.sequence,
    eventType: event.eventType,
    status: event.status,
    occurredAt: event.occurredAt,
    branch: event.branch,
    failureReason: null,
  }));

/** "Dhanmondi, Dhaka" — or "—" when the projection returned null. */
export const areaDistrictLabel = (
  value: { area: string; district: string } | null,
): string => {
  if (!value) return "—";
  return [value.area, value.district].filter(Boolean).join(", ") || "—";
};

/** "Agrabad Hub · Agrabad, Chattogram" — public branch info only. */
export const branchLocationLabel = (branch: PublicTrackingBranch | null): string | null => {
  if (!branch) return null;
  const place = [branch.area, branch.district].filter(Boolean).join(", ");
  return [branch.name, place].filter(Boolean).join(" · ") || null;
};
