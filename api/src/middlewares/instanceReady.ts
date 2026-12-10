import type { NextFunction, Request, Response } from 'express';
import connectDB from '../config/db.js';
import { ERROR_CODES } from '../constants/index.js';
import { initializeAuth } from '../modules/auth/auth.config.js';
import { logger } from '../utils/logger.js';
import { sendError } from '../utils/response.js';

/**
 * Memoized per-instance startup for serverless hosting (docs/
 * vercel-deployment-audit.md C1/C2).
 *
 * On Vercel every function instance must establish its own MongoDB
 * connection and Better Auth instance before traffic arrives — there is no
 * `app.listen` startup phase to await. The promise is memoized at module
 * scope so concurrent requests on a cold instance share one attempt, and a
 * failed attempt is cleared so the next request can retry.
 */
let instanceReadiness: Promise<void> | null = null;

const ensureInstanceReady = (): Promise<void> => {
  if (!instanceReadiness) {
    const pending = (async () => {
      await connectDB();
      await initializeAuth();
      logger.info('instance_ready', {});
    })();

    instanceReadiness = pending;
    // Clear the memo on failure; callers awaiting `pending` handle the
    // rejection themselves, this branch only resets the state.
    void pending.catch(() => {
      instanceReadiness = null;
    });
  }

  return instanceReadiness;
};

/**
 * Gates every request until the instance is initialized.
 *
 * Mounted only when `VERCEL` is set (app.ts); locally, `src/server.ts`
 * performs the same startup before `app.listen`, and the test suite runs
 * without a database by design.
 *
 * `/health` is exempted from the gate: liveness must answer even when the
 * database is unreachable. It still kicks initialization in the background,
 * so a warm-up probe (cron/monitoring) also warms the connection.
 */
export const instanceReady = (req: Request, res: Response, next: NextFunction): void => {
  if (req.path === '/health') {
    void ensureInstanceReady().catch(() => undefined);
    next();
    return;
  }

  ensureInstanceReady()
    .then(() => next())
    .catch((error: unknown) => {
      logger.error('instance_init_failed', {
        message: error instanceof Error ? error.message : String(error),
      });
      sendError(
        res,
        503,
        ERROR_CODES.SERVICE_UNAVAILABLE,
        'The service is not ready yet. Please retry shortly.',
      );
    });
};
