import type { NextFunction, Request, Response } from 'express';
import { toNodeHandler } from 'better-auth/node';
import { getAuth, type BetterAuthInstance } from './auth.config.js';

let cachedAuthRef: BetterAuthInstance | null = null;
let cachedHandler: ReturnType<typeof toNodeHandler> | null = null;

/**
 * Express catch-all handler for `/api/auth/*splat`.
 *
 * Mounted before `express.json()` so Better Auth receives the raw request
 * stream. Delegates to the active Better Auth instance and forwards
 * initialization errors (e.g. DB not ready -> 503) to the global error handler.
 */
export const authRouteHandler = (req: Request, res: Response, next: NextFunction): void => {
  try {
    const auth = getAuth();
    if (auth !== cachedAuthRef || !cachedHandler) {
      cachedAuthRef = auth;
      cachedHandler = toNodeHandler(auth);
    }

    void cachedHandler(req, res).catch(next);
  } catch (error) {
    next(error);
  }
};
