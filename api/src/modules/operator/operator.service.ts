import {
  ACTOR_ROLES,
  ERROR_CODES,
  PARCEL_STATUSES,
  TRACKING_EVENT_TYPES,
  type DeliveryFailureReason,
  type ParcelStatus,
} from '../../constants/index.js';
import { AppError } from '../../utils/errors.js';
import {
  getOperatorRepo,
  setOperatorRepoForTesting,
  type OperatorAppliedEvent,
  type OperatorBranchRef,
  type OperatorEventInput,
  type OperatorListParams,
  type OperatorParcelFilter,
  type OperatorParcelRecord,
  type OperatorParcelRow,
  type OperatorPeriod,
  type OperatorTransitionInput,
} from './operator.repo.js';
import type { OperatorListView } from './operator.validation.js';

export { setOperatorRepoForTesting };

/**
 * Operator dashboard, branch-scoped lists and status transitions
 * (docs/api-design.md §5.8–§5.10, business-workflows §3/§9/§10/§13.2).
 *
 * Every function derives the branch from the session actor — a client-supplied
 * `branchId` is never read. Transitions are validated against the §3 table and
 * applied through a conditional status update (§14 concurrency rules), so a
 * duplicate or racing action loses with 409 instead of writing twice.
 */

// ---------------------------------------------------------------------------
// Actor and actions
// ---------------------------------------------------------------------------

export interface OperatorActor {
  /** Session user id — recorded on history rows, never exposed publicly. */
  userId: string;
  /** Assigned branch from the authenticated user record (never from input). */
  branchId: string;
  requestId?: string;
}

export const OPERATOR_ACTIONS = [
  'receive-origin',
  'dispatch',
  'receive-destination',
  'out-for-delivery',
  'fail',
  'retry',
  'deliver',
] as const;

export type OperatorAction = (typeof OPERATOR_ACTIONS)[number];
export type OperatorAvailableAction = OperatorAction | 'collect-cod';

// ---------------------------------------------------------------------------
// Pure transition rules (business-workflows §3 table)
// ---------------------------------------------------------------------------

type TransitionPlanField = 'originBranchId' | 'destinationBranchId' | 'currentBranchId';

interface TransitionPlan {
  fromStatus: ParcelStatus;
  toStatus: ParcelStatus;
  scope: { field: TransitionPlanField; branchId: string; paymentStatus?: string };
}

const P = PARCEL_STATUSES;

/**
 * Status + branch preconditions for one action, straight from the §3 table.
 * Returns `null` when the parcel may not take this action (wrong status or
 * wrong branch) — the caller turns that into `409 INVALID_STATE_TRANSITION`.
 * Branch-only mismatch on a *connected* parcel is a409 too: the operator can
 * already see the parcel in their scoped lists, so nothing is leaked; a
 * parcel outside the operator's branch never reaches this function (404).
 */
export const planOperatorTransition = (
  action: OperatorAction,
  parcel: OperatorParcelRecord,
  branchId: string,
): TransitionPlan | null => {
  switch (action) {
    case 'receive-origin':
      // Requires BOOKED; operator branch = origin (§5.10).
      if (parcel.status !== P.BOOKED || parcel.originBranchId !== branchId) return null;
      return {
        fromStatus: P.BOOKED,
        toStatus: P.RECEIVED_AT_ORIGIN,
        scope: { field: 'originBranchId', branchId },
      };

    case 'dispatch':
      // Requires RECEIVED_AT_ORIGIN; operator branch = origin/current;
      // origin != destination (§5.10) — same-branch parcels go out for
      // delivery from the origin stage instead.
      if (parcel.status !== P.RECEIVED_AT_ORIGIN || parcel.originBranchId !== branchId) {
        return null;
      }
      if (parcel.originBranchId === parcel.destinationBranchId) return null;
      return {
        fromStatus: P.RECEIVED_AT_ORIGIN,
        toStatus: P.IN_TRANSIT,
        scope: { field: 'originBranchId', branchId },
      };

    case 'receive-destination':
      // Requires IN_TRANSIT; operator branch = destination (§5.10).
      if (parcel.status !== P.IN_TRANSIT || parcel.destinationBranchId !== branchId) return null;
      return {
        fromStatus: P.IN_TRANSIT,
        toStatus: P.RECEIVED_AT_DESTINATION,
        scope: { field: 'destinationBranchId', branchId },
      };

    case 'out-for-delivery':
      // Requires RECEIVED_AT_DESTINATION, or RECEIVED_AT_ORIGIN when
      // origin = destination (§5.10); operator branch = destination/current.
      if (parcel.destinationBranchId !== branchId) return null;
      if (parcel.status === P.RECEIVED_AT_DESTINATION) {
        return {
          fromStatus: P.RECEIVED_AT_DESTINATION,
          toStatus: P.OUT_FOR_DELIVERY,
          scope: { field: 'destinationBranchId', branchId },
        };
      }
      if (
        parcel.status === P.RECEIVED_AT_ORIGIN &&
        parcel.originBranchId === parcel.destinationBranchId
      ) {
        return {
          fromStatus: P.RECEIVED_AT_ORIGIN,
          toStatus: P.OUT_FOR_DELIVERY,
          scope: { field: 'destinationBranchId', branchId },
        };
      }
      return null;

    case 'fail':
      // Requires OUT_FOR_DELIVERY; operator branch = destination (§3 T6,
      // §10.1). The reason enum is required and validated separately.
      if (
        parcel.status !== P.OUT_FOR_DELIVERY ||
        parcel.destinationBranchId !== branchId ||
        (parcel.paymentMethod === 'COD' && parcel.paymentStatus !== 'UNPAID')
      ) {
        return null;
      }
      return {
        fromStatus: P.OUT_FOR_DELIVERY,
        toStatus: P.DELIVERY_FAILED,
        scope: {
          field: 'destinationBranchId',
          branchId,
          ...(parcel.paymentMethod === 'COD' ? { paymentStatus: 'UNPAID' } : {}),
        },
      };

    case 'retry':
      // Requires DELIVERY_FAILED; operator branch = destination (§10.2).
      if (parcel.status !== P.DELIVERY_FAILED || parcel.destinationBranchId !== branchId) {
        return null;
      }
      return {
        fromStatus: P.DELIVERY_FAILED,
        toStatus: P.OUT_FOR_DELIVERY,
        scope: { field: 'destinationBranchId', branchId },
      };

    case 'deliver':
      if (
        parcel.status !== P.OUT_FOR_DELIVERY ||
        parcel.destinationBranchId !== branchId ||
        parcel.paymentStatus !== 'PAID'
      ) {
        return null;
      }
      return {
        fromStatus: P.OUT_FOR_DELIVERY,
        toStatus: P.DELIVERED,
        scope: {
          field: 'destinationBranchId',
          branchId,
          paymentStatus: 'PAID',
        },
      };
  }
};

/** Actions this operator may run on this parcel right now (list DTO field). */
export const eligibleOperatorActions = (
  parcel: OperatorParcelRecord,
  branchId: string,
): OperatorAvailableAction[] => {
  const actions: OperatorAvailableAction[] = OPERATOR_ACTIONS.filter(
    (action) => planOperatorTransition(action, parcel, branchId) !== null,
  );
  if (
    parcel.status === P.OUT_FOR_DELIVERY &&
    parcel.destinationBranchId === branchId &&
    parcel.paymentMethod === 'COD' &&
    parcel.paymentStatus === 'UNPAID'
  ) {
    actions.push('collect-cod');
  }
  return actions;
};

export interface ResolvedOperatorTransition extends OperatorTransitionInput {
  parcelId: string;
}

/**
 * Builds the full conditional update + history event for an action.
 * `null` means a precondition failed (status/branch/missing reason).
 */
export const resolveOperatorTransition = (
  action: OperatorAction,
  parcel: OperatorParcelRecord,
  actor: OperatorActor,
  options: {
    now: Date;
    note?: string;
    reason?: DeliveryFailureReason;
    branchSnapshot?: { name: string; area: string; district: string } | null;
  },
): ResolvedOperatorTransition | null => {
  const plan = planOperatorTransition(action, parcel, actor.branchId);
  if (!plan) return null;
  if (action === 'fail' && !options.reason) return null;

  const set: Record<string, string | number | Date | null> = {};
  const event: OperatorEventInput = {
    eventType: TRACKING_EVENT_TYPES.BOOKED,
    fromStatus: plan.fromStatus,
    toStatus: plan.toStatus,
    branchId: '',
    fromBranchId: null,
    toBranchId: null,
    actorUserId: actor.userId,
    actorRole: ACTOR_ROLES.OPERATOR,
    branchSnapshot: options.branchSnapshot ?? null,
    failureReason: null,
    note: options.note ?? null,
    attemptNo: null,
    occurredAt: options.now,
    requestId: actor.requestId ?? null,
  };

  switch (action) {
    case 'receive-origin':
      set.currentBranchId = parcel.originBranchId;
      event.eventType = TRACKING_EVENT_TYPES.RECEIVED_AT_ORIGIN;
      event.branchId = parcel.originBranchId;
      break;

    case 'dispatch':
      set.currentBranchId = null;
      event.eventType = TRACKING_EVENT_TYPES.DISPATCHED;
      event.branchId = parcel.originBranchId;
      event.fromBranchId = parcel.originBranchId;
      event.toBranchId = parcel.destinationBranchId;
      break;

    case 'receive-destination':
      set.currentBranchId = parcel.destinationBranchId;
      event.eventType = TRACKING_EVENT_TYPES.RECEIVED_AT_DESTINATION;
      event.branchId = parcel.destinationBranchId;
      break;

    case 'out-for-delivery':
      set.currentBranchId = parcel.destinationBranchId;
      event.eventType = TRACKING_EVENT_TYPES.OUT_FOR_DELIVERY;
      event.branchId = parcel.destinationBranchId;
      break;

    case 'fail':
      // §10.1: deliveryAttempts += 1, lastFailureReason/At, no COD payment.
      set.currentBranchId = parcel.destinationBranchId;
      set.lastFailureReason = options.reason ?? null;
      set.lastFailureAt = options.now;
      set.deliveryAttempts = parcel.deliveryAttempts + 1;
      event.eventType = TRACKING_EVENT_TYPES.DELIVERY_FAILED;
      event.branchId = parcel.destinationBranchId;
      event.failureReason = options.reason ?? null;
      event.attemptNo = parcel.deliveryAttempts + 1;
      break;

    case 'retry':
      // §10.2: status → OUT_FOR_DELIVERY, history RETRY_SCHEDULED. The
      // attempt counter only grows on failure (database-design §5.3).
      set.currentBranchId = parcel.destinationBranchId;
      event.eventType = TRACKING_EVENT_TYPES.RETRY_SCHEDULED;
      event.branchId = parcel.destinationBranchId;
      event.attemptNo = parcel.deliveryAttempts + 1;
      break;

    case 'deliver':
      set.currentBranchId = parcel.destinationBranchId;
      set.deliveredAt = options.now;
      event.eventType = TRACKING_EVENT_TYPES.DELIVERED;
      event.branchId = parcel.destinationBranchId;
      break;
  }

  // Prior values of every field we write — used to roll back the standalone
  // (non-transactional) path if the history insert fails.
  const previous: Record<string, string | number | Date | null> = {
    statusUpdatedAt: parcel.statusUpdatedAt,
  };
  if ('currentBranchId' in set) previous.currentBranchId = parcel.currentBranchId;
  if ('lastFailureReason' in set) previous.lastFailureReason = parcel.lastFailureReason;
  if ('lastFailureAt' in set) previous.lastFailureAt = parcel.lastFailureAt;
  if ('deliveryAttempts' in set) previous.deliveryAttempts = parcel.deliveryAttempts;
  if ('deliveredAt' in set) previous.deliveredAt = parcel.deliveredAt;

  return {
    parcelId: parcel.id,
    fromStatus: plan.fromStatus,
    toStatus: plan.toStatus,
    scope: plan.scope,
    set,
    previous,
    event,
  };
};

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

const notFound = (): AppError =>
  new AppError(404, ERROR_CODES.NOT_FOUND, 'Resource not found.');

const ACTION_LABELS: Record<OperatorAction, string> = {
  'receive-origin': 'receive at origin',
  dispatch: 'dispatch',
  'receive-destination': 'receive at destination',
  'out-for-delivery': 'mark out for delivery',
  fail: 'record a failed delivery',
  retry: 'retry the delivery',
  deliver: 'confirm delivery',
};

const invalidTransition = (action: OperatorAction): AppError =>
  new AppError(
    409,
    ERROR_CODES.INVALID_STATE_TRANSITION,
    `This parcel isn't ready to ${ACTION_LABELS[action]} right now. Refresh the list and try again.`,
  );

const branchUnavailable = (message: string): AppError =>
  new AppError(403, ERROR_CODES.BRANCH_UNAVAILABLE, message);

// ---------------------------------------------------------------------------
// Dashboard (§5.8 + business-workflows §13.2)
// ---------------------------------------------------------------------------

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` of an instant in Asia/Dhaka (no DST — UTC+6 year round). */
const dhakaDateString = (date: Date): string =>
  new Date(date.getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 10);

/** 00:00:00.000 Asia/Dhaka of the day containing `date`. */
const dhakaDayStart = (date: Date): Date => {
  const local = date.getTime() + DHAKA_OFFSET_MS;
  return new Date(Math.floor(local / DAY_MS) * DAY_MS - DHAKA_OFFSET_MS);
};

/** Parses `YYYY-MM-DD` as a Dhaka day; `null` for impossible dates. */
const parseDhakaDate = (value: string): Date | null => {
  const parsed = new Date(`${value}T00:00:00+06:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  return dhakaDateString(parsed) === value ? parsed : null;
};

const periodValidationError = (field: string, message: string): AppError =>
  new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, [{ field, message }]);

export interface OperatorDashboardResponse {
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
  period: { from: string; to: string; timezone: 'Asia/Dhaka' };
}

/**
 * Resolves the reporting period (default: today in Asia/Dhaka). Status counts
 * are point-in-time per §13.2 — only the COD sum is range-scoped.
 */
const resolvePeriod = (
  from: string | undefined,
  to: string | undefined,
): { label: { from: string; to: string }; bounds: OperatorPeriod } => {
  const today = dhakaDayStart(new Date());
  const toStart = to ? parseDhakaDate(to) : today;
  if (!toStart) {
    throw periodValidationError('to', 'to must be a real calendar date (YYYY-MM-DD).');
  }
  const fromStart = from ? parseDhakaDate(from) : toStart;
  if (!fromStart) {
    throw periodValidationError('from', 'from must be a real calendar date (YYYY-MM-DD).');
  }
  if (fromStart.getTime() > toStart.getTime()) {
    throw periodValidationError('from', 'from must not be after to.');
  }
  return {
    label: { from: dhakaDateString(fromStart), to: dhakaDateString(toStart) },
    bounds: { from: fromStart, to: new Date(toStart.getTime() + DAY_MS - 1) },
  };
};

export const getOperatorDashboard = async (input: {
  actor: OperatorActor;
  from?: string;
  to?: string;
}): Promise<OperatorDashboardResponse> => {
  const repo = getOperatorRepo();
  const branch = await repo.getBranch(input.actor.branchId);
  if (!branch) throw branchUnavailable('Assigned branch is not available.');
  if (branch.status !== 'ACTIVE') throw branchUnavailable('Assigned branch is currently inactive.');

  const { label, bounds } = resolvePeriod(input.from, input.to);
  const branchId = input.actor.branchId;
  const count = (filter: OperatorParcelFilter) => repo.countParcels(filter);

  const [
    awaitingReception,
    atBranchNow,
    incoming,
    readyToSend,
    outForDelivery,
    delivered,
    failed,
    codCollectedPoisha,
  ] = await Promise.all([
    // Stage 12 queue: the receive-at-origin worklist (same predicate as the
    // `awaiting_reception` list view — business-workflows §3 T1).
    count({ field: 'originBranchId', branchId, status: P.BOOKED }),
    // §13.2: at branch now = current branch + a branch-held status.
    count({
      field: 'currentBranchId',
      branchId,
      status: [P.RECEIVED_AT_ORIGIN, P.RECEIVED_AT_DESTINATION, P.DELIVERY_FAILED],
    }),
    count({ field: 'destinationBranchId', branchId, status: P.IN_TRANSIT }),
    count({ field: 'originBranchId', branchId, status: P.RECEIVED_AT_ORIGIN }),
    count({ field: 'destinationBranchId', branchId, status: P.OUT_FOR_DELIVERY }),
    count({ field: 'destinationBranchId', branchId, status: P.DELIVERED }),
    count({ field: 'destinationBranchId', branchId, status: P.DELIVERY_FAILED }),
    repo.sumCodCollected(branchId, bounds),
  ]);

  return {
    branch: { id: branch.id, code: branch.branchCode, name: branch.name },
    counts: {
      awaitingReception,
      atBranchNow,
      incoming,
      readyToSend,
      outForDelivery,
      delivered,
      failed,
      codCollectedPoisha,
    },
    period: { ...label, timezone: 'Asia/Dhaka' },
  };
};

// ---------------------------------------------------------------------------
// Branch-scoped list (§5.9 + §13.2 view semantics)
// ---------------------------------------------------------------------------

const viewFilter = (view: OperatorListView, branchId: string): OperatorParcelFilter => {
  switch (view) {
    case 'at_branch':
      return {
        field: 'currentBranchId',
        branchId,
        status: [P.RECEIVED_AT_ORIGIN, P.RECEIVED_AT_DESTINATION, P.DELIVERY_FAILED],
      };
    case 'incoming':
      return { field: 'destinationBranchId', branchId, status: P.IN_TRANSIT };
    case 'booked_here':
      return { field: 'originBranchId', branchId };
    case 'destined_here':
      return { field: 'destinationBranchId', branchId };
    case 'awaiting_reception':
      return { field: 'originBranchId', branchId, status: P.BOOKED };
    case 'out_for_delivery':
      return { field: 'destinationBranchId', branchId, status: P.OUT_FOR_DELIVERY };
    case 'failed':
      return { field: 'destinationBranchId', branchId, status: P.DELIVERY_FAILED };
  }
};

export interface OperatorBranchRefResponse {
  id: string;
  code: string;
  name: string;
  district: string | null;
}

export interface OperatorParcelListItem {
  id: string;
  trackingId: string;
  status: string;
  /** Booking time (UTC ISO); clients render Asia/Dhaka. */
  createdAt: string;
  statusUpdatedAt: string;
  weightGrams: number;
  paymentMethod: string;
  codProductAmountPoisha: number;
  totalDuePoisha: number;
  deliveryAttempts: number;
  lastFailureReason: string | null;
  origin: OperatorBranchRefResponse | null;
  destination: OperatorBranchRefResponse | null;
  /** Actions this operator may run on this row right now (server-computed). */
  availableActions: OperatorAvailableAction[];
}

/** Type alias (not interface) so it stays assignable to `ResponseMeta`. */
export type OperatorListMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export interface OperatorListResult {
  items: OperatorParcelListItem[];
  meta: OperatorListMeta;
}

const toBranchRefResponse = (ref: OperatorBranchRef | null): OperatorBranchRefResponse | null =>
  ref
    ? { id: ref.id, code: ref.code, name: ref.name, district: ref.district }
    : null;

const toListItem = (row: OperatorParcelRow, branchId: string): OperatorParcelListItem => ({
  id: row.id,
  trackingId: row.trackingId,
  status: row.status,
  createdAt: row.createdAt.toISOString(),
  statusUpdatedAt: row.statusUpdatedAt.toISOString(),
  weightGrams: row.weightGrams,
  paymentMethod: row.paymentMethod,
  codProductAmountPoisha: row.codProductAmountPoisha,
  totalDuePoisha: row.totalDuePoisha,
  deliveryAttempts: row.deliveryAttempts,
  lastFailureReason: row.lastFailureReason,
  origin: toBranchRefResponse(row.origin),
  destination: toBranchRefResponse(row.destination),
  availableActions: eligibleOperatorActions(row, branchId),
});

export const listOperatorParcels = async (input: {
  actor: OperatorActor;
  view: OperatorListView;
  search?: string;
  status?: ParcelStatus;
  page: number;
  limit: number;
  sort: 'createdAt:desc' | 'createdAt:asc' | 'trackingId:asc' | 'trackingId:desc';
}): Promise<OperatorListResult> => {
  const filter = viewFilter(input.view, input.actor.branchId);
  if (input.status) filter.status = input.status;

  const [sortField, direction] = input.sort.split(':');
  const params: OperatorListParams = {
    filter,
    search: input.search,
    page: input.page,
    limit: input.limit,
    sortField: sortField === 'trackingId' ? 'trackingId' : 'createdAt',
    sortDirection: direction === 'asc' ? 1 : -1,
  };

  const { items, total } = await getOperatorRepo().listParcels(params);
  return {
    items: items.map((row) => toListItem(row, input.actor.branchId)),
    meta: {
      page: input.page,
      limit: input.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / input.limit)),
    },
  };
};

// ---------------------------------------------------------------------------
// Actions (§5.10)
// ---------------------------------------------------------------------------

const toEventSummary = (event: OperatorAppliedEvent) => ({
  id: event.id,
  eventType: event.eventType,
  fromStatus: event.fromStatus,
  toStatus: event.toStatus,
  occurredAt: event.occurredAt.toISOString(),
  attemptNo: event.attemptNo,
  failureReason: event.failureReason,
});

export interface OperatorActionResult {
  parcel: OperatorParcelListItem;
  event: ReturnType<typeof toEventSummary>;
}

/**
 * Runs one documented transition. Order of checks mirrors security-plan
 * §5.3: session role → fresh branch (middleware) → resource scope (404 for
 * foreign parcels) → state rules (409) → conditional write (409 on races).
 */
export const runOperatorAction = async (input: {
  actor: OperatorActor;
  parcelId: string;
  action: OperatorAction;
  note?: string;
  reason?: DeliveryFailureReason;
}): Promise<OperatorActionResult> => {
  const repo = getOperatorRepo();

  // Fresh branch check (security-plan T25): an operator whose branch was
  // deactivated mid-session cannot write, even if the middleware ran earlier.
  const branch = await repo.getBranch(input.actor.branchId);
  if (!branch) throw branchUnavailable('Assigned branch is not available.');
  if (branch.status !== 'ACTIVE') {
    throw branchUnavailable('Assigned branch is currently inactive.');
  }

  const parcel = await repo.getScopedParcel(input.actor.branchId, input.parcelId);
  if (!parcel) throw notFound();

  const resolution = resolveOperatorTransition(input.action, parcel, input.actor, {
    now: new Date(),
    note: input.note,
    reason: input.reason,
    branchSnapshot: { name: branch.name, area: branch.area, district: branch.district },
  });
  if (!resolution) throw invalidTransition(input.action);

  const result = await repo.applyTransition(resolution);
  if (result.outcome === 'conflict') {
    throw new AppError(
      409,
      ERROR_CODES.CONFLICT,
      'This parcel was just updated by another request. Refresh and try again.',
    );
  }
  if (result.outcome === 'invalid') throw invalidTransition(input.action);

  // Re-read so the response carries the persisted state (and branch refs).
  const fresh = await repo.getScopedParcel(input.actor.branchId, input.parcelId);
  if (!fresh) throw notFound();

  return { parcel: toListItem(fresh, input.actor.branchId), event: toEventSummary(result.event) };
};

// Re-exported for convenience: the transition rules take the repo record type.
export type { OperatorParcelRecord };

/** Namespaced service surface (mirrors `parcelService`). */
export const operatorService = {
  getOperatorDashboard,
  listOperatorParcels,
  runOperatorAction,
};
