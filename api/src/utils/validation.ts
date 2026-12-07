import mongoose from 'mongoose';
import { z } from 'zod';

const BD_PHONE_REGEX = /^(?:\+?880|0)1[3-9]\d{8}$/;
const EMPLOYEE_ID_REGEX = /^[A-Z0-9-]{2,30}$/;

/**
 * Normalizes a Bangladeshi phone number to `+8801XXXXXXXXX` format.
 * Throws if the value does not match a valid Bangladeshi mobile number.
 */
export const normalizeBdPhone = (value: string): string => {
  const trimmed = value.trim();
  if (!BD_PHONE_REGEX.test(trimmed)) {
    throw new Error('Phone must be a valid Bangladeshi mobile number (e.g. 01712345678 or +8801712345678).');
  }

  if (trimmed.startsWith('+880')) {
    return trimmed;
  }
  if (trimmed.startsWith('880')) {
    return `+${trimmed}`;
  }
  // Starts with 01...
  return `+88${trimmed}`;
};

export const bdPhoneSchema = z
  .string()
  .trim()
  .refine((val) => BD_PHONE_REGEX.test(val), {
    message: 'Phone must be a valid Bangladeshi mobile number (e.g. 01712345678 or +8801712345678).',
  })
  .transform(normalizeBdPhone);

export const optionalBdPhoneSchema = z
  .union([bdPhoneSchema, z.literal(''), z.null()])
  .optional()
  .transform((val) => (val === '' || val === undefined ? null : val));

export const employeeIdSchema = z
  .string()
  .trim()
  .transform((val) => val.toUpperCase())
  .refine((val) => EMPLOYEE_ID_REGEX.test(val), {
    message: 'Employee ID must be 2–30 uppercase alphanumeric characters or hyphens.',
  });

export const optionalEmployeeIdSchema = z
  .union([employeeIdSchema, z.literal(''), z.null()])
  .optional()
  .transform((val) => (val === '' || val === undefined ? null : val));

export const objectIdStringSchema = z
  .string()
  .trim()
  .refine((val) => mongoose.Types.ObjectId.isValid(val), {
    message: 'Must be a valid ObjectId.',
  });

/**
 * Mongoose path validator: value must be an integer.
 * Used for every money (poisha) and weight (grams) path so fractional or
 * non-numeric values can never be stored (docs/database-design.md §8).
 * Null/undefined pass through: nullable paths are covered by their own
 * `required` rules, and Mongoose's built-in `min` skips null as well.
 */
export const integerValidator = (message = 'Value must be an integer.') => ({
  validator: (value: unknown): boolean =>
    value === null ||
    value === undefined ||
    (typeof value === 'number' && Number.isInteger(value)),
  message,
});

/**
 * Checks whether an arbitrary payload contains MongoDB operator keys (`$`-prefixed
 * or dotted keys) at any nesting depth so raw operator injection is rejected.
 */
export const hasMongoOperatorKeys = (value: unknown): boolean => {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some(hasMongoOperatorKeys);
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (key.startsWith('$') || key.includes('.')) {
      return true;
    }
    if (hasMongoOperatorKeys(nested)) {
      return true;
    }
  }
  return false;
};
