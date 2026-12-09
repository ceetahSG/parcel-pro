import { z } from 'zod';
import {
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

const calendarDate = (field: string) =>
  z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${field} must be a calendar date (YYYY-MM-DD).`);

export const reportsPeriodQuerySchema = z
  .object({
    from: calendarDate('from').optional(),
    to: calendarDate('to').optional(),
  })
  .strict();

export const parcelReportQuerySchema = z
  .object({
    from: calendarDate('from').optional(),
    to: calendarDate('to').optional(),
    status: z.enum(Object.values(PARCEL_STATUSES) as [ParcelStatus, ...ParcelStatus[]]).optional(),
    paymentMethod: z.enum([PAYMENT_KINDS.PREPAID, PAYMENT_KINDS.COD]).optional(),
    paymentStatus: z
      .enum(Object.values(PARCEL_PAYMENT_STATUSES) as [ParcelPaymentStatus, ...ParcelPaymentStatus[]])
      .optional(),
    originBranchId: objectIdStringSchema.optional(),
    destinationBranchId: objectIdStringSchema.optional(),
    search: z.string().trim().max(120).optional(),
    sort: z
      .enum(['createdAt:desc', 'createdAt:asc', 'trackingId:asc', 'trackingId:desc'])
      .default('createdAt:desc'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const parcelReportExportQuerySchema = parcelReportQuerySchema
  .omit({ page: true, limit: true })
  .strict();

export const branchPerformanceQuerySchema = z
  .object({
    from: calendarDate('from').optional(),
    to: calendarDate('to').optional(),
    branchId: objectIdStringSchema.optional(),
  })
  .strict();

export const paymentReportQuerySchema = z
  .object({
    from: calendarDate('from').optional(),
    to: calendarDate('to').optional(),
    kind: z.enum(Object.values(PAYMENT_KINDS) as [PaymentKind, ...PaymentKind[]]).optional(),
    method: z.enum(Object.values(PAYMENT_METHODS) as [PaymentMethod, ...PaymentMethod[]]).optional(),
    status: z.enum(Object.values(PAYMENT_STATUSES) as [PaymentStatus, ...PaymentStatus[]]).optional(),
    branchId: objectIdStringSchema.optional(),
    search: z.string().trim().max(120).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const paymentReportExportQuerySchema = paymentReportQuerySchema
  .omit({ page: true, limit: true })
  .strict();
