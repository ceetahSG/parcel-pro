/**
 * Pure display helpers for the operator dashboard and branch parcel lists
 * (Stage 12). Mirrors the verified API DTOs from
 * api/src/modules/operator/operator.service.ts (docs/api-design.md
 * §5.8–§5.10) — no fetching here, so every function is unit-testable with
 * `node --test`.
 *
 * The server owns the branch scope and the action eligibility
 * (`availableActions`); these helpers only label and navigate what it
 * returns. Client-side filtering never decides what an operator may do.
 */

import { FAILURE_REASON_LABELS } from "./parcel-display.ts";

// ---------------------------------------------------------------------------
// API DTO mirrors (client-side view of the documented envelopes)
// ---------------------------------------------------------------------------

/** Branch reference embedded in operator list rows and the dashboard. */
export interface OperatorBranchRef {
  id: string;
  code: string;
  name: string;
  district: string | null;
}

/** Operator transitions and COD collection exposed by the API. */
export type OperatorAction =
  | "receive-origin"
  | "dispatch"
  | "receive-destination"
  | "out-for-delivery"
  | "fail"
  | "retry"
  | "deliver"
  | "collect-cod";

/** `GET /api/v1/operator/parcels` item — OperatorParcelListItem. */
export interface OperatorListItem {
  id: string;
  trackingId: string;
  status: string;
  /** Booking time (UTC ISO); rendered in Asia/Dhaka. */
  createdAt: string;
  statusUpdatedAt: string;
  weightGrams: number;
  paymentMethod: string;
  codProductAmountPoisha: number;
  totalDuePoisha: number;
  deliveryAttempts: number;
  lastFailureReason: string | null;
  origin: OperatorBranchRef | null;
  destination: OperatorBranchRef | null;
  /** Server-computed: actions this operator may run on this row right now. */
  availableActions: OperatorAction[];
}

/** `meta` envelope of the operator list response. */
export interface OperatorListMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/** `GET /api/v1/operator/dashboard` data (§5.8 + business-workflows §13.2). */
export interface OperatorDashboard {
  branch: { id: string; code: string; name: string };
  counts: {
    awaitingReception: number;
    atBranchNow: number;
    incoming: number;
    readyToSend: number;
    outForDelivery: number;
    delivered: number;
    failed: number;
    codCollectedPoisha: number;
  };
  period: { from: string; to: string; timezone: string };
}

/** `POST /operator/parcels/:id/<action>` data — OperatorActionResult. */
export interface OperatorActionResult {
  parcel: OperatorListItem;
  event: {
    id: string;
    eventType: string;
    fromStatus: string | null;
    toStatus: string;
    occurredAt: string;
    attemptNo: number | null;
    failureReason: string | null;
  };
}

// ---------------------------------------------------------------------------
// List views (§5.9 + business-workflows §13.2 workflow queues)
// ---------------------------------------------------------------------------

export const OPERATOR_LIST_VIEWS = [
  "at_branch",
  "incoming",
  "booked_here",
  "destined_here",
  "awaiting_reception",
  "out_for_delivery",
  "failed",
] as const;

export type OperatorListView = (typeof OPERATOR_LIST_VIEWS)[number];

/** Chip labels, ordered the way the branch queue presents them. */
export const OPERATOR_VIEW_LABELS: Record<OperatorListView, string> = {
  awaiting_reception: "Awaiting reception",
  at_branch: "At branch",
  incoming: "Incoming",
  out_for_delivery: "Out for delivery",
  failed: "Failed delivery",
  booked_here: "Booked here",
  destined_here: "Destined here",
};

/** Short explanations shown in the empty state of each view. */
export const OPERATOR_VIEW_HINTS: Record<OperatorListView, string> = {
  awaiting_reception:
    "Parcels booked to this branch that haven't been received at the counter yet.",
  at_branch:
    "Parcels physically held at this branch right now — received, awaiting dispatch or a delivery retry.",
  incoming: "In-transit parcels bound for this branch.",
  out_for_delivery: "Parcels a courier has taken out for delivery from this branch.",
  failed: "Deliveries that failed and are waiting for a retry at this branch.",
  booked_here: "Every parcel whose journey starts at this branch.",
  destined_here: "Every parcel whose destination is this branch.",
};

export const isOperatorView = (value: string): value is OperatorListView =>
  (OPERATOR_LIST_VIEWS as readonly string[]).includes(value);

export const operatorViewLabel = (view: string): string =>
  isOperatorView(view) ? OPERATOR_VIEW_LABELS[view] : "Branch parcels";

// ---------------------------------------------------------------------------
// URL ↔ query helpers (URL is the source of truth for view/page/search)
// ---------------------------------------------------------------------------

export const OPERATOR_PARCELS_PAGE_SIZE = 20;

/**
 * Sanitises search params through a reader callback: a known view, a
 * positive integer page and a trimmed search term. Anything else collapses
 * to the default so a hand-edited URL can never produce a 400 from the API.
 */
export const parseOperatorSearchParams = (
  read: (name: string) => string | undefined,
): { view: OperatorListView; page: number; search?: string } => {
  const rawView = read("view");
  const view: OperatorListView =
    rawView && isOperatorView(rawView) ? rawView : "at_branch";

  const rawPage = Number.parseInt(read("page") ?? "", 10);
  const page = Number.isFinite(rawPage) && rawPage > 1 ? rawPage : 1;

  const search = read("search")?.trim();
  return search ? { view, page, search } : { view, page };
};

/** Query string for `GET /api/v1/operator/parcels` (view + limit always explicit). */
export const buildOperatorParcelsQuery = (query: {
  view: OperatorListView;
  page?: number;
  search?: string;
}): string => {
  const params = new URLSearchParams({
    view: query.view,
    limit: String(OPERATOR_PARCELS_PAGE_SIZE),
  });
  const search = query.search?.trim();
  if (search) params.set("search", search);
  if (query.page && query.page > 1) params.set("page", String(query.page));
  return `?${params.toString()}`;
};

/**
 * Browser href for the operator parcel list (view/page/search only — the
 * wire's `limit` is handled by `buildOperatorParcelsQuery`). The default
 * view is omitted so `/operator/parcels` stays the canonical clean URL.
 */
export const buildOperatorParcelsHref = (
  pathname: string,
  query: {
    view?: OperatorListView;
    page?: number;
    search?: string;
  } = {},
): string => {
  const params = new URLSearchParams();
  if (query.view && isOperatorView(query.view) && query.view !== "at_branch") {
    params.set("view", query.view);
  }
  const search = query.search?.trim();
  if (search) params.set("search", search);
  if (query.page && query.page > 1) params.set("page", String(query.page));
  const queryString = params.toString();
  return queryString ? `${pathname}?${queryString}` : pathname;
};

// ---------------------------------------------------------------------------
// Transition actions (§5.10) — labels for buttons and confirmations
// ---------------------------------------------------------------------------

export const OPERATOR_ACTIONS = [
  "receive-origin",
  "dispatch",
  "receive-destination",
  "out-for-delivery",
  "fail",
  "retry",
  "deliver",
  "collect-cod",
] as const;

export const isOperatorAction = (value: string): value is OperatorAction =>
  (OPERATOR_ACTIONS as readonly string[]).includes(value);

/** Button labels. */
export const OPERATOR_ACTION_LABELS: Record<OperatorAction, string> = {
  "receive-origin": "Receive at origin",
  dispatch: "Dispatch",
  "receive-destination": "Receive at destination",
  "out-for-delivery": "Mark out for delivery",
  fail: "Record failed delivery",
  retry: "Retry delivery",
  deliver: "Confirm delivery",
  "collect-cod": "Collect COD",
};

/** Confirmation copy: what the transition does, in workflow terms (§3). */
export const OPERATOR_ACTION_DESCRIPTIONS: Record<OperatorAction, string> = {
  "receive-origin":
    "Marks the parcel as received at this branch's counter (Booked → Received at origin) and records it in the tracking history.",
  dispatch:
    "Sends the parcel to the next branch on its route (Received at origin → In transit) and records it in the tracking history.",
  "receive-destination":
    "Marks the in-transit parcel as received at this branch (In transit → Received at destination) and records it in the tracking history.",
  "out-for-delivery":
    "Hands the parcel to a courier for delivery (Received at destination → Out for delivery) and records it in the tracking history.",
  fail:
    "Records a failed delivery attempt with a required reason. The parcel stays at this branch for a retry.",
  retry:
    "Schedules another delivery attempt for a failed parcel (Delivery failed → Out for delivery).",
  deliver:
    "Confirms that the parcel was handed to the receiver and records the delivery in tracking history.",
  "collect-cod":
    "Record cash received. The collected amount must be at least the exact COD amount due; any excess is change.",
};

export const operatorActionLabel = (action: string): string =>
  isOperatorAction(action) ? OPERATOR_ACTION_LABELS[action] : "Update parcel";

/** Parse a taka input into integer poisha without floating-point arithmetic. */
export const parseTakaToPoisha = (raw: string): number | null => {
  const match = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(raw.trim());
  if (!match) return null;
  const amount = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(amount) ? amount : null;
};

/**
 * Filters a server-provided `availableActions` array down to actions this
 * build of the client understands. The server stays authoritative — this
 * only keeps an older client from rendering a button it can't label.
 */
export const knownOperatorActions = (actions: readonly string[]): OperatorAction[] =>
  actions.filter(isOperatorAction);

/**
 * Actions whose button is *shown* for a row's status — a client-side mirror
 * of the §3 transition table, used only to render candidates. The button is
 * enabled solely when the server also lists the action in `availableActions`,
 * so eligibility is always decided by the API, never here.
 */
export const candidateOperatorActions = (row: {
  status: string;
  origin: { id: string } | null;
  destination: { id: string } | null;
}): OperatorAction[] => {
  switch (row.status) {
    case "BOOKED":
      return ["receive-origin"];
    case "RECEIVED_AT_ORIGIN":
      // Same-branch parcels skip dispatch (§5.10) and go straight out.
      return row.origin && row.destination && row.origin.id === row.destination.id
        ? ["out-for-delivery"]
        : ["dispatch"];
    case "IN_TRANSIT":
      return ["receive-destination"];
    case "RECEIVED_AT_DESTINATION":
      return ["out-for-delivery"];
    case "OUT_FOR_DELIVERY":
      return ["fail"];
    case "DELIVERY_FAILED":
      return ["retry"];
    default:
      return [];
  }
};

/**
 * Buttons to render for a row: the status candidates plus anything the
 * server marked available (so a server-side rule this build doesn't mirror
 * still gets a button), deduplicated and in candidate order.
 */
export const operatorRowActions = (row: {
  status: string;
  origin: { id: string } | null;
  destination: { id: string } | null;
  availableActions: readonly string[];
}): OperatorAction[] => {
  const candidates = candidateOperatorActions(row);
  const available = knownOperatorActions(row.availableActions);
  const extra = available.filter((action) => !candidates.includes(action));
  return [...candidates, ...extra];
};

// ---------------------------------------------------------------------------
// Dashboard stat cards (§13.2)
// ---------------------------------------------------------------------------

export type OperatorStatKey = Exclude<
  keyof OperatorDashboard["counts"],
  "codCollectedPoisha"
>;

export interface OperatorStatCard {
  key: OperatorStatKey;
  label: string;
  /** Query the list page opens when the card is clicked. */
  view: OperatorListView;
}

/**
 * Dashboard tiles in the order the operator reads them: work waiting at
 * this branch first, then movement, then outcomes. Each card deep-links to
 * the matching branch-scoped list — no dead-end numbers. Views overlap by
 * design (business-workflows §13.2), so the labels stay explicit.
 */
export const OPERATOR_STAT_CARDS: OperatorStatCard[] = [
  { key: "awaitingReception", label: "Awaiting reception", view: "awaiting_reception" },
  { key: "atBranchNow", label: "At branch now", view: "at_branch" },
  { key: "readyToSend", label: "Ready to send", view: "at_branch" },
  { key: "incoming", label: "Incoming", view: "incoming" },
  { key: "outForDelivery", label: "Out for delivery", view: "out_for_delivery" },
  { key: "failed", label: "Failed delivery", view: "failed" },
  { key: "delivered", label: "Delivered", view: "destined_here" },
];

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

/**
 * Weight for list rows: grams below 1 kg, otherwise kilograms with at most
 * two decimals and no trailing zeros (1500 → "1.5 kg", 500 → "500 g").
 */
export const formatWeightGrams = (grams: number): string => {
  if (!Number.isFinite(grams) || grams < 0) return "—";
  if (grams < 1000) return `${grams} g`;
  return `${Number((grams / 1000).toFixed(2))} kg`;
};

// ---------------------------------------------------------------------------
// Failure reasons for the fail dialog (approved enum, §5.10)
// ---------------------------------------------------------------------------

/** Order shown in the fail-reason select; labels come from parcel-display. */
export const OPERATOR_FAILURE_REASONS = [
  "RECIPIENT_UNAVAILABLE",
  "WRONG_ADDRESS",
  "RECIPIENT_REFUSED",
  "PHONE_UNREACHABLE",
  "OTHER",
] as const;

export type OperatorFailureReason = (typeof OPERATOR_FAILURE_REASONS)[number];

export const isOperatorFailureReason = (value: string): value is OperatorFailureReason =>
  (OPERATOR_FAILURE_REASONS as readonly string[]).includes(value);

/** `{ value, label }` options for the fail-reason select. */
export const operatorFailureReasonOptions = (): Array<{
  value: OperatorFailureReason;
  label: string;
}> =>
  OPERATOR_FAILURE_REASONS.map((value) => ({
    value,
    label: FAILURE_REASON_LABELS[value] ?? value,
  }));
