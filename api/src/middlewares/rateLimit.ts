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

/**
 * Public tracking limiter (security-plan §11: "Public tracking —
 * 30/min/IP"). Keyed by IP only: putting the Tracking ID in the key would
 * give every guessed ID its own budget and defeat enumeration resistance.
 * Per-ID visibility comes from the `rate_limit_exceeded`/access logs.
 * The test budget (100) sits below the global 2000 so the suite can prove
 * *this* limiter fires, not the general one.
 */
export const publicTrackingLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: () => (env.NODE_ENV === 'test' ? 100 : 30),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  passOnStoreError: true,
  handler: rateLimitHandler,
});

/**
 * Operator action limiter (security-plan §11: "Operator actions —
 * 120/min/operator"). Keyed on the authenticated operator's user id so the
 * budget follows the operator rather than the IP; falls back to the IP when
 * the request has not been authenticated yet.
 */
export const operatorActionLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: () => (env.NODE_ENV === 'test' ? 2000 : 120),
  keyGenerator: (req) => {
    const userId = (req as { user?: { id?: string } }).user?.id;
    return userId ?? req.ip ?? 'unknown';
  },
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  passOnStoreError: true,
  validate: { keyGeneratorIpFallback: false },
  handler: rateLimitHandler,
});

/** Payment initiation and COD collection limiter, keyed by authenticated user where available. */
export const paymentActionLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: () => (env.NODE_ENV === 'test' ? 2000 : 20),
  keyGenerator: (req) => {
    const userId = (req as { user?: { id?: string } }).user?.id;
    return userId ?? req.ip ?? 'unknown';
  },
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  passOnStoreError: true,
  validate: { keyGeneratorIpFallback: false },
  handler: rateLimitHandler,
});

/** Public gateway callback limiter; callback verification remains server-side. */
export const paymentWebhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: () => (env.NODE_ENV === 'test' ? 2000 : 120),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  passOnStoreError: true,
  handler: rateLimitHandler,
});
