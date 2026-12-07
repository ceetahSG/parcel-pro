import type { NextFunction, Request, Response } from 'express';
import { logger } from '../utils/logger.js';

/** Paths that are polled by load balancers; keep them out of the info stream. */
const QUIET_PATHS = new Set(['/health', '/health/ready', '/api/v1/health']);

/**
 * One structured log line per completed request: method, path, status,
 * latency and requestId. Logged on `finish` so it also covers errors and
 * streaming responses.
 */
export const requestLogger = (req: Request, res: Response, next: NextFunction): void => {
  const startedAt = process.hrtime.bigint();

  res.on('finish', () => {
    const durationMs = Math.round(Number(process.hrtime.bigint() - startedAt) / 1e5) / 10;
    const fields = {
      method: req.method,
      path: req.originalUrl,
      status: res.statusCode,
      durationMs,
      requestId: req.requestId,
    };

    if (QUIET_PATHS.has(req.path)) {
      logger.debug('http_request', fields);
    } else if (res.statusCode >= 500) {
      logger.error('http_request', fields);
    } else if (res.statusCode >= 400) {
      logger.warn('http_request', fields);
    } else {
      logger.info('http_request', fields);
    }
  });

  next();
};
