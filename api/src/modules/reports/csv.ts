import { DHAKA_OFFSET_MS } from '../../utils/dhaka-period.js';

/**
 * Formula-injection characters per OWASP CSV Injection guidance.
 * Any cell whose value (even after leading whitespace) begins with one of
 * these characters is prefixed with a single quote so spreadsheet clients
 * treat it as literal text rather than an executable formula.
 */
const FORMULA_PREFIX_REGEX = /^[\s\u00A0]*[=+\-@\t\r]/;

export const sanitizeCsvCell = (value: unknown): string => {
  if (value === null || value === undefined) {
    return '';
  }

  const raw = String(value);
  const neutralized = FORMULA_PREFIX_REGEX.test(raw) ? `'${raw}` : raw;

  if (
    neutralized.includes(',') ||
    neutralized.includes('"') ||
    neutralized.includes('\n') ||
    neutralized.includes('\r') ||
    neutralized.startsWith("'")
  ) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }

  return neutralized;
};

export const formatCsvRow = (cells: ReadonlyArray<unknown>): string =>
  `${cells.map(sanitizeCsvCell).join(',')}\r\n`;

export const formatPoishaAsBdtCsv = (poisha: number | null | undefined): string => {
  if (poisha === null || poisha === undefined || !Number.isFinite(poisha)) {
    return '0.00';
  }
  return (Math.trunc(poisha) / 100).toFixed(2);
};

export const formatDhakaTimestampCsv = (date: Date | string | null | undefined): string => {
  if (!date) return '';
  const parsed = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(parsed.getTime())) return '';
  const local = new Date(parsed.getTime() + DHAKA_OFFSET_MS);
  return `${local.toISOString().slice(0, 19).replace('T', ' ')} +06:00`;
};
