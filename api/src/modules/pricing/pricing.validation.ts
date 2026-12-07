import { z } from 'zod';
import { objectIdStringSchema } from '../../utils/validation.js';

/**
 * POST /api/v1/public/fee-quotes request body (docs/api-design.md §5.1).
 *
 * - Exactly one input mode: both branch IDs or both districts.
 * - `weightGrams` must be an integer; business bounds (positive, within the
 *   active rule's max) are enforced by the pricing service as
 *   `400 INVALID_WEIGHT`, matching the documented failure table.
 * - `.strict()` rejects unknown keys, so a client-supplied price
 *   (e.g. `deliveryFeePoisha`) can never be accepted.
 */
export const feeQuoteSchema = z
  .object({
    originBranchId: objectIdStringSchema.optional(),
    destinationBranchId: objectIdStringSchema.optional(),
    originDistrict: z
      .string()
      .trim()
      .min(2, 'Origin district must be at least 2 characters.')
      .max(50, 'Origin district must be at most 50 characters.')
      .optional(),
    destinationDistrict: z
      .string()
      .trim()
      .min(2, 'Destination district must be at least 2 characters.')
      .max(50, 'Destination district must be at most 50 characters.')
      .optional(),
    weightGrams: z
      .number({
        error: (issue) =>
          issue.input === undefined
            ? 'weightGrams is required.'
            : 'weightGrams must be a number.',
      })
      .int('weightGrams must be an integer number of grams.'),
  })
  .strict()
  .superRefine((value, ctx) => {
    const hasBranchIds =
      value.originBranchId !== undefined || value.destinationBranchId !== undefined;
    const hasDistricts =
      value.originDistrict !== undefined || value.destinationDistrict !== undefined;

    if (hasBranchIds && hasDistricts) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['originDistrict'],
        message: 'Provide either branch IDs or districts, not both.',
      });
      return;
    }

    if (hasBranchIds) {
      if (value.originBranchId === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['originBranchId'],
          message: 'originBranchId is required with destinationBranchId.',
        });
      }
      if (value.destinationBranchId === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['destinationBranchId'],
          message: 'destinationBranchId is required with originBranchId.',
        });
      }
      return;
    }

    if (hasDistricts) {
      if (value.originDistrict === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['originDistrict'],
          message: 'originDistrict is required with destinationDistrict.',
        });
      }
      if (value.destinationDistrict === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['destinationDistrict'],
          message: 'destinationDistrict is required with originDistrict.',
        });
      }
      return;
    }

    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['originBranchId'],
      message: 'Provide origin and destination as branch IDs or as districts.',
    });
  });
