import { z } from 'zod';
import {
  BRANCH_STATUSES,
  PARCEL_PAYMENT_STATUSES,
  PARCEL_STATUSES,
  PAYMENT_KINDS,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  type ParcelPaymentStatus,
  type ParcelStatus,
  type PaymentKind,
  type PaymentMethod,
  type PaymentStatus,
} from '../../constants/index.js';
import { objectIdStringSchema } from '../../utils/validation.js';

/**
 * Query/body validation for the admin endpoints (docs/api-design.md §3.5,
 * §5.11–§5.15).
 *
 * Bodies are `.strict()` (security-plan T22): undocumented keys such as
 * `role`, `status` (on edit bodies), `branchId` or any privileged id are
 * rejected, so clients can never mass-assign fields that the server derives
 * (actor, scope, role) or that only dedicated endpoints may change (status).
 */

const calendarDate = (field: string) =>
  z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${field} must be a calendar date (YYYY-MM-DD).`);

/** `GET /admin/dashboard?from&to` — optional Asia/Dhaka calendar dates (§5.11). */
export const adminDashboardQuerySchema = z
  .object({
    from: calendarDate('from').optional(),
    to: calendarDate('to').optional(),
  })
  .strict();

/** `GET /admin/branches` — search + status filter + pagination (§3.5). */
export const adminBranchListQuerySchema = z
  .object({
    search: z.string().trim().max(100).optional(),
    status: z.enum([BRANCH_STATUSES.ACTIVE, BRANCH_STATUSES.INACTIVE]).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

/** Shared `:id` param for admin detail/mutation routes. */
export const adminIdParamSchema = z
  .object({
    id: objectIdStringSchema,
  })
  .strict();

/**
 * Branch code: uppercase `^[A-Z0-9-]{2,20}` (docs/api-design.md §6,
 * database-design §5.2). Input is uppercased before validation so
 * `dhaka-01` and `DHAKA-01` are the same code — the model's unique index
 * is the final authority and maps duplicates to `409 CONFLICT`.
 */
const branchCodeSchema = z
  .string()
  .trim()
  .min(2, 'Branch code must be at least 2 characters.')
  .max(20, 'Branch code must be at most 20 characters.')
  .toUpperCase()
  .regex(/^[A-Z0-9-]+$/, 'Branch code may contain only letters, numbers and hyphens.');

/** Required-field rules mirror the branch model (branch.model.ts §5.2). */
export const createBranchSchema = z
  .object({
    branchCode: branchCodeSchema,
    name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(100, 'Name must be at most 100 characters.'),
    addressLine: z
      .string()
      .trim()
      .min(5, 'Address must be at least 5 characters.')
      .max(300, 'Address must be at most 300 characters.'),
    district: z.string().trim().min(2, 'District is required.').max(50, 'District must be at most 50 characters.'),
    area: z.string().trim().min(2, 'Area is required.').max(100, 'Area must be at most 100 characters.'),
    phone: z.string().trim().min(11, 'Phone must be at least 11 characters.').max(20, 'Phone must be at most 20 characters.'),
  })
  .strict();

/**
 * `PATCH /admin/branches/:id` — partial edit. Status is deliberately absent:
 * it changes only through `/status`, so a body can never flip activation as
 * a side effect of an information edit.
 */
export const updateBranchSchema = z
  .object({
    branchCode: branchCodeSchema.optional(),
    name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(100, 'Name must be at most 100 characters.').optional(),
    addressLine: z
      .string()
      .trim()
      .min(5, 'Address must be at least 5 characters.')
      .max(300, 'Address must be at most 300 characters.')
      .optional(),
    district: z.string().trim().min(2, 'District is required.').max(50, 'District must be at most 50 characters.').optional(),
    area: z.string().trim().min(2, 'Area is required.').max(100, 'Area must be at most 100 characters.').optional(),
    phone: z.string().trim().min(11, 'Phone must be at least 11 characters.').max(20, 'Phone must be at most 20 characters.').optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update.',
  });

/** `PATCH /admin/branches/:id/status` — explicit activate/inactivate only. */
export const adminBranchStatusSchema = z
  .object({
    status: z.enum([BRANCH_STATUSES.ACTIVE, BRANCH_STATUSES.INACTIVE]),
  })
  .strict();

/**
 * `GET /admin/parcels` — all-parcels oversight with tracking-ID search and
 * the §3.5 filters (status, payment status, origin, destination) plus
 * `customerId` so a customer's parcel history reuses the same list (§5.15
 * customer detail). Sort keys are whitelisted — never raw column names.
 */
export const adminParcelListQuerySchema = z
  .object({
    search: z.string().trim().max(120).optional(),
    status: z.enum(Object.values(PARCEL_STATUSES) as [ParcelStatus, ...ParcelStatus[]]).optional(),
    paymentStatus: z
      .enum(Object.values(PARCEL_PAYMENT_STATUSES) as [ParcelPaymentStatus, ...ParcelPaymentStatus[]])
      .optional(),
    originBranchId: objectIdStringSchema.optional(),
    destinationBranchId: objectIdStringSchema.optional(),
    customerId: objectIdStringSchema.optional(),
    sort: z
      .enum(['createdAt:desc', 'createdAt:asc', 'trackingId:asc', 'trackingId:desc'])
      .default('createdAt:desc'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

/**
 * `GET /admin/payments` — read-only payment monitoring (§5.15): method,
 * kind, status, branch and an Asia/Dhaka calendar-date range. There is no
 * write body anywhere on this resource — payments are gateway-owned.
 */
export const adminPaymentListQuerySchema = z
  .object({
    kind: z.enum(Object.values(PAYMENT_KINDS) as [PaymentKind, ...PaymentKind[]]).optional(),
    method: z.enum(Object.values(PAYMENT_METHODS) as [PaymentMethod, ...PaymentMethod[]]).optional(),
    status: z.enum(Object.values(PAYMENT_STATUSES) as [PaymentStatus, ...PaymentStatus[]]).optional(),
    branchId: objectIdStringSchema.optional(),
    from: calendarDate('from').optional(),
    to: calendarDate('to').optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();
