import rateLimit from 'express-rate-limit';
import type { Request, Response } from 'express';
import env from '../config/env.js';
import { ERROR_CODES } from '../constants/index.js';
import { logger } from '../utils/logger.js';
import { sendError } from '../utils/response.js';

const rateLimitHandler = (req: Request, res: Response): void => {
  logger.warn('rate_limit_exceeded', {
    requestId: req.requestId,
    method: req.method,
    path: req.originalUrl,
    ip: req.ip,
  });

  sendError(
    res,
    429,
    ERROR_CODES.RATE_LIMITED,
    'Too many requests. Please wait a moment and try again.',
  );
};

/**
 * Rate limiter for Better Auth endpoints (`/api/auth/*`).
 * Read-only session checks (`GET /api/auth/get-session`) get a higher budget
 * while state-changing auth operations (sign-in, sign-up, reset) are tightly limited.
 */
export const authRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: (req) => {
    if (env.NODE_ENV === 'test') {
      return 1000;
    }
    return req.method === 'GET' ? 120 : 20;
  },
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  passOnStoreError: true,
  handler: rateLimitHandler,
});

/** General rate limiter for `/api/v1/*` routes. */
export const apiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: () => (env.NODE_ENV === 'test' ? 2000 : 300),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  passOnStoreError: true,
  handler: rateLimitHandler,
});
