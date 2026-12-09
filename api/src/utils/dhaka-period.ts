import { ERROR_CODES } from '../constants/index.js';
import { AppError } from './errors.js';

/**
 * Asia/Dhaka calendar-day helpers (no DST — UTC+6 year round).
 *
 * Shared by the operator dashboard (docs/api-design.md §5.8) and the admin
 * dashboard/payments (§5.11, §5.15), so both report the same day boundaries.
 */
export const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
export const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` of an instant in Asia/Dhaka. */
export const dhakaDateString = (date: Date): string =>
  new Date(date.getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 10);

/** 00:00:00.000 Asia/Dhaka of the day containing `date`. */
export const dhakaDayStart = (date: Date): Date => {
  const local = date.getTime() + DHAKA_OFFSET_MS;
  return new Date(Math.floor(local / DAY_MS) * DAY_MS - DHAKA_OFFSET_MS);
};

/** Parses `YYYY-MM-DD` as a Dhaka day; `null` for impossible dates. */
export const parseDhakaDate = (value: string): Date | null => {
  const parsed = new Date(`${value}T00:00:00+06:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  return dhakaDateString(parsed) === value ? parsed : null;
};

/** `400 VALIDATION_ERROR` with a field-scoped detail, shared by both dashboards. */
export const periodValidationError = (field: string, message: string): AppError =>
  new AppError(400, ERROR_CODES.VALIDATION_ERROR, message, [{ field, message }]);
