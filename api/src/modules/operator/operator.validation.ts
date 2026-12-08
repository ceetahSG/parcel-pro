import { z } from 'zod';
import {
  DELIVERY_FAILURE_REASONS,
  PARCEL_STATUSES,
  type ParcelStatus,
} from '../../constants/index.js';
import { objectIdStringSchema } from '../../utils/validation.js';

/**
 * Query/body validation for the operator endpoints
 * (docs/api-design.md §5.8–§5.10).
 *
 * Bodies are `.strict()` (security-plan T22): undocumented keys such as
 * `status`, `branchId` or `actor` are rejected, so clients can never supply
 * the branch or actor — both are derived from the session on the server.
 */

/**
 * Branch-scoped list views. The first four are the documented §5.9 enum;
 * `awaiting_reception`, `out_for_delivery` and `failed` are the Stage 12
 * operator workflow queues, defined by business-workflows §13.2:
 *
 * - awaiting reception: `originBranchId = branch` AND status `BOOKED`
 * - out for delivery:   `destinationBranchId = branch` AND status `OUT_FOR_DELIVERY`
 * - failed:             `destinationBranchId = branch` AND status `DELIVERY_FAILED`
 */
export const OPERATOR_LIST_VIEWS = [
  'at_branch',
  'incoming',
  'booked_here',
  'destined_here',
  'awaiting_reception',
  'out_for_delivery',
  'failed',
] as const;

export type OperatorListView = (typeof OPERATOR_LIST_VIEWS)[number];

export const operatorListQuerySchema = z
  .object({
    view: z.enum(OPERATOR_LIST_VIEWS).default('at_branch'),
    /** Matches the tracking ID (case-insensitive, literal). */
    search: z.string().trim().max(120).optional(),
    /** Optional status refinement on top of the view (§13.2 "can filter"). */
    status: z.enum(Object.values(PARCEL_STATUSES) as [ParcelStatus, ...ParcelStatus[]]).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    sort: z
      .enum(['createdAt:desc', 'createdAt:asc', 'trackingId:asc', 'trackingId:desc'])
      .default('createdAt:desc'),
  })
  .strict();

/**
 * Dashboard date range (docs/api-design.md §5.8): calendar dates in
 * `YYYY-MM-DD`, interpreted as Asia/Dhaka days. Calendar validity (e.g.
 * rejecting `2026-02-30`) is checked by the service when it builds bounds.
 */
export const dashboardQuerySchema = z
  .object({
    from: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'from must be a calendar date (YYYY-MM-DD).')
      .optional(),
    to: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'to must be a calendar date (YYYY-MM-DD).')
      .optional(),
  })
  .strict();

export const operatorParcelIdParamSchema = z
  .object({
    id: objectIdStringSchema,
  })
  .strict();

/** Optional operational note on a transition (private history field, §5.4). */
const noteSchema = z
  .string()
  .trim()
  .min(1, 'note must not be empty.')
  .max(500, 'note must be at most 500 characters.');

/**
 * `{}` or `{ note }` — used by receive-origin/dispatch/receive-destination/
 * out-for-delivery/retry. `.optional()` tolerates a body-less POST; the
 * controller normalises `undefined` to `{}`.
 */
export const operatorNoteBodySchema = z
  .object({
    note: noteSchema.optional(),
  })
  .strict()
  .optional();

/** `POST /operator/parcels/:id/fail` — reason from the approved enum (§5.10). */
export const operatorFailBodySchema = z
  .object({
    reason: z.enum(DELIVERY_FAILURE_REASONS),
    note: noteSchema.optional(),
  })
  .strict();
