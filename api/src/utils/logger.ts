import env from '../config/env.js';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

/** Strip inline credentials from anything that reaches the logs. */
const redact = (value: string): string => value.replace(/:\/\/[^/@\s]+@/g, '://***@');

const log = (level: LogLevel, message: string, fields: Record<string, unknown> = {}): void => {
  if (LEVEL_ORDER[level] < LEVEL_ORDER[env.LOG_LEVEL]) {
    return;
  }

  const safeFields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    safeFields[key] = typeof value === 'string' ? redact(value) : value;
  }

  const line = JSON.stringify({
    level,
    time: new Date().toISOString(),
    message: redact(message),
    ...safeFields,
  });

  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
};

/**
 * Minimal structured JSON logger (docs/system-architecture.md §13).
 * One JSON object per line so any log shipper can parse it without a
 * bespoke transport. Swap for pino later without touching call sites.
 */
export const logger = {
  debug: (message: string, fields?: Record<string, unknown>): void => log('debug', message, fields),
  info: (message: string, fields?: Record<string, unknown>): void => log('info', message, fields),
  warn: (message: string, fields?: Record<string, unknown>): void => log('warn', message, fields),
  error: (message: string, fields?: Record<string, unknown>): void => log('error', message, fields),
};
