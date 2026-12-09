import { z } from 'zod';
import { objectIdStringSchema } from '../../utils/validation.js';

export const parcelPaymentParamSchema = z.object({ id: objectIdStringSchema }).strict();
export const paymentIdParamSchema = z.object({ id: objectIdStringSchema }).strict();

export const initiatePaymentBodySchema = z.object({}).strict().optional();

export const codCollectionBodySchema = z
  .object({
    collectedAmountPoisha: z
      .number()
      .int()
      .min(0)
      .max(Number.MAX_SAFE_INTEGER),
  })
  .strict();
