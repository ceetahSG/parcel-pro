import { z } from 'zod';
import { PARCEL_STATUSES, PAYMENT_KINDS, type ParcelStatus } from '../../constants/index.js';
import { bdPhoneSchema, objectIdStringSchema } from '../../utils/validation.js';

/**
 * Plain text fields are trimmed and must not contain HTML tags
 * (docs/api-design.md §5.2: "text trimmed, no HTML").
 */
const plainText = (min: number, max: number, label: string) =>
  z
    .string()
    .trim()
    .min(min, `${label} must be at least ${min} characters.`)
    .max(max, `${label} must be at most ${max} characters.`)
    .refine((value) => !/<[^>]*>/.test(value), {
      message: `${label} must not contain HTML tags.`,
    });

const parcelPartySchema = z
  .object({
    name: plainText(2, 100, 'name'),
    phone: bdPhoneSchema,
    addressLine: plainText(5, 300, 'addressLine'),
    area: plainText(2, 100, 'area'),
    district: plainText(2, 50, 'district'),
    division: plainText(2, 50, 'division'),
  })
  .strict();

/**
 * POST /api/v1/parcels request body (docs/api-design.md §5.2).
 *
 * Mass-assignment defence: `.strict()` rejects every undocumented key, so
 * `customerId`, `status`, `paymentStatus`, `trackingId`, `deliveryFeePoisha`
 * and friends can never be supplied by the client — they are always derived
 * server-side. The client price is never accepted; fees come from the
 * pricing service.
 */
export const createParcelSchema = z
  .object({
    originBranchId: objectIdStringSchema,
    destinationBranchId: objectIdStringSchema,
    sender: parcelPartySchema,
    receiver: parcelPartySchema,
    weightGrams: z
      .number({ error: (issue) =>
        issue.input === undefined ? 'weightGrams is required.' : 'weightGrams must be a number.' })
      .int('weightGrams must be an integer number of grams.'),
    // No cap: the cap is the active rule's maxWeightGrams (Q-44 still open).
    declaredValuePoisha: z
      .number()
      .int('declaredValuePoisha must be an integer number of poisha.')
      .min(0, 'declaredValuePoisha must not be negative.')
      .nullable()
      .optional(),
    // Free text: the controlled taxonomy is Q-41 (open). Matches the model.
    category: plainText(2, 50, 'category').nullable().optional(),
    description: plainText(1, 500, 'description'),
    deliveryInstructions: plainText(1, 500, 'deliveryInstructions').nullable().optional(),
    paymentMethod: z.enum([PAYMENT_KINDS.PREPAID, PAYMENT_KINDS.COD]),
    // Integer type only at the route (same split as weight/price in §5.1):
    // the service enforces the COD/prepaid business rules so the documented
    // codes (COD_AMOUNT_REQUIRED, INVALID_AMOUNT) surface instead of a
    // generic validation error.
    codProductAmountPoisha: z
      .number()
      .int('codProductAmountPoisha must be an integer number of poisha.')
      .optional(),
  })
  .strict();

/**
 * GET /api/v1/parcels query (docs/api-design.md §5.3). Stage 9 implements
 * pagination + status filtering; `search`/`from`/`to`/`sort` are documented
 * but deferred. Sort is fixed to `-createdAt`.
 */
export const listParcelsQuerySchema = z
  .object({
    status: z
      .enum(Object.values(PARCEL_STATUSES) as [ParcelStatus, ...ParcelStatus[]])
      .optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const parcelIdParamSchema = z
  .object({
    id: objectIdStringSchema,
  })
  .strict();

/**
 * Required `Idempotency-Key` header for POST /api/v1/parcels — a UUID that
 * becomes `parcels.clientRequestId`, unique per customer (database-design
 * §5.3), so duplicate submissions return the original parcel.
 */
export const idempotencyKeySchema = z
  .string()
  .trim()
  .refine(
    (value) =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value),
    { message: 'Idempotency-Key must be a UUID.' },
  );
