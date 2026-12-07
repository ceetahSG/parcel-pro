import { z } from 'zod';
import { ACCOUNT_STATUSES, USER_ROLES } from '../../constants/index.js';
import {
  objectIdStringSchema,
  optionalBdPhoneSchema,
  optionalEmployeeIdSchema,
} from '../../utils/validation.js';

const safeHttpImageUrl = z
  .string()
  .trim()
  .url('Image must be a valid URL.')
  .refine((value) => value.startsWith('https://') || value.startsWith('http://'), {
    message: 'Image URL must use http or https.',
  });

export const updateProfileSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Name must be at least 2 characters.')
      .max(100, 'Name must be at most 100 characters.')
      .optional(),
    phone: optionalBdPhoneSchema,
    image: z
      .union([safeHttpImageUrl, z.literal(''), z.null()])
      .optional()
      .transform((val) => (val === '' || val === undefined ? null : val)),
  })
  .strict();

export const createOperatorSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Name must be at least 2 characters.')
      .max(100, 'Name must be at most 100 characters.'),
    email: z.string().trim().email('Valid email is required.').toLowerCase(),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters.')
      .max(128, 'Password must be at most 128 characters.'),
    phone: optionalBdPhoneSchema,
    employeeId: optionalEmployeeIdSchema,
    branchId: objectIdStringSchema,
  })
  .strict();

export const updateOperatorSchema = z
  .object({
    branchId: objectIdStringSchema.optional(),
    accountStatus: z
      .enum([ACCOUNT_STATUSES.ACTIVE, ACCOUNT_STATUSES.SUSPENDED, ACCOUNT_STATUSES.DEACTIVATED])
      .optional(),
    reason: z.string().trim().min(3).max(300).optional(),
  })
  .strict()
  .refine((data) => data.branchId !== undefined || data.accountStatus !== undefined, {
    message: 'At least one of branchId or accountStatus must be provided.',
  });

export const createAdminSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Name must be at least 2 characters.')
      .max(100, 'Name must be at most 100 characters.'),
    email: z.string().trim().email('Valid email is required.').toLowerCase(),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters.')
      .max(128, 'Password must be at most 128 characters.'),
    phone: optionalBdPhoneSchema,
    employeeId: optionalEmployeeIdSchema,
  })
  .strict();

export const updateUserStatusSchema = z
  .object({
    accountStatus: z.enum([
      ACCOUNT_STATUSES.ACTIVE,
      ACCOUNT_STATUSES.SUSPENDED,
      ACCOUNT_STATUSES.DEACTIVATED,
    ]),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();

export const listUsersQuerySchema = z
  .object({
    role: z.enum([USER_ROLES.CUSTOMER, USER_ROLES.OPERATOR, USER_ROLES.ADMIN]).optional(),
    accountStatus: z
      .enum([ACCOUNT_STATUSES.ACTIVE, ACCOUNT_STATUSES.SUSPENDED, ACCOUNT_STATUSES.DEACTIVATED])
      .optional(),
    branchId: objectIdStringSchema.optional(),
    search: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const userIdParamSchema = z
  .object({
    id: objectIdStringSchema,
  })
  .strict();
