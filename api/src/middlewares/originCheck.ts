import type { NextFunction, Request, Response } from 'express';
import env from '../config/env.js';
import { ERROR_CODES } from '../constants/index.js';
import { logger } from '../utils/logger.js';
import { sendError } from '../utils/response.js';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const extractOrigin = (rawHeader: string): string | null => {
  try {
    return new URL(rawHeader).origin;
  } catch {
    return null;
  }
};

/**
 * Defence-in-depth CSRF check (docs/security-plan.md §17.2).
 *
 * For state-changing requests, when an `Origin` (or fallback `Referer`) header
 * is present, verify that its origin belongs to the configured allow-list.
 * Non-browser API clients without Origin/Referer remain permitted, and
 * signature-verified payment webhooks are exempted.
 */
export const originCheck = (req: Request, res: Response, next: NextFunction): void => {
  if (!STATE_CHANGING_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  if (req.path.startsWith('/api/v1/webhooks/')) {
    next();
    return;
  }

  const rawOrigin = req.get('origin');
  const rawReferer = req.get('referer');
  const candidateHeader = rawOrigin ?? rawReferer;

  if (!candidateHeader) {
    next();
    return;
  }

  const candidateOrigin = extractOrigin(candidateHeader);
  const allowedOrigins = new Set(
    [
      ...env.CORS_ORIGINS,
      env.BETTER_AUTH_URL,
      env.FRONTEND_URL,
    ].filter((value): value is string => Boolean(value)),
  );

  if (!candidateOrigin || !allowedOrigins.has(candidateOrigin)) {
    logger.warn('origin_check_rejected', {
      requestId: req.requestId,
      method: req.method,
      path: req.originalUrl,
      candidateOrigin,
    });

    sendError(
      res,
      403,
      ERROR_CODES.FORBIDDEN,
      'Request origin is not permitted.',
    );
    return;
  }

  next();
};
