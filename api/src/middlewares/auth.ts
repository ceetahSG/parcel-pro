import { fromNodeHeaders } from 'better-auth/node';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import {
  ACCOUNT_STATUSES,
  ERROR_CODES,
  USER_ROLES,
  type UserRole,
} from '../constants/index.js';
import { AUTH_SESSION_COOKIE_NAMES, getAuth } from '../modules/auth/auth.config.js';
import { authService } from '../modules/auth/auth.service.js';
import type { AuthUser } from '../modules/auth/auth.types.js';
import { Branch } from '../modules/branch/branch.model.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

const clearAuthSessionCookies = (res: Response): void => {
  for (const cookieName of AUTH_SESSION_COOKIE_NAMES) {
    res.clearCookie(cookieName, { path: '/' });
  }
};

/**
 * Resolves the Better Auth session from request cookies/headers and loads the
 * fresh user record directly from MongoDB so stale session state is never trusted.
 */
export const requireAuth: RequestHandler = async (
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const auth = getAuth();
    const sessionResult = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!sessionResult?.session || !sessionResult.user) {
      next(new AppError(401, ERROR_CODES.UNAUTHENTICATED, 'Authentication is required.'));
      return;
    }

    const freshUser = await authService.getFreshUserById(sessionResult.user.id);
    if (!freshUser) {
      next(new AppError(401, ERROR_CODES.UNAUTHENTICATED, 'Authentication is required.'));
      return;
    }

    req.user = freshUser;
    req.authSession = {
      id: sessionResult.session.id,
      token: sessionResult.session.token,
      userId: sessionResult.session.userId,
      expiresAt: new Date(sessionResult.session.expiresAt),
    };

    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Enforces immediate account lockout for suspended or deactivated users.
 * Must run after `requireAuth`. Revokes any lingering sessions and clears
 * session cookies before rejecting with `403 ACCOUNT_INACTIVE`.
 */
export const requireActiveUser: RequestHandler = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    if (!req.user) {
      next(new AppError(401, ERROR_CODES.UNAUTHENTICATED, 'Authentication is required.'));
      return;
    }

    if (req.user.accountStatus !== ACCOUNT_STATUSES.ACTIVE) {
      try {
        await authService.revokeUserSessions(req.user.id);
      } catch (revokeError) {
        logger.warn('inactive_user_session_revoke_failed', {
          requestId: req.requestId,
          userId: req.user.id,
          message: revokeError instanceof Error ? revokeError.message : String(revokeError),
        });
      }

      clearAuthSessionCookies(res);
      next(
        new AppError(
          403,
          ERROR_CODES.ACCOUNT_INACTIVE,
          'Your account is suspended or deactivated.',
        ),
      );
      return;
    }

    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Standard authenticated-and-active guard chain for protected routes.
 */
export const requireAuthenticated: RequestHandler[] = [requireAuth, requireActiveUser];

/**
 * Role-based authorization middleware. Fails closed if `req.user` is missing,
 * inactive, or does not hold one of `allowedRoles`.
 */
export const requireRole = (...allowedRoles: UserRole[]): RequestHandler => {
  const allowed = new Set<UserRole>(allowedRoles);

  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, ERROR_CODES.UNAUTHENTICATED, 'Authentication is required.'));
      return;
    }

    if (req.user.accountStatus !== ACCOUNT_STATUSES.ACTIVE) {
      next(
        new AppError(
          403,
          ERROR_CODES.ACCOUNT_INACTIVE,
          'Your account is suspended or deactivated.',
        ),
      );
      return;
    }

    if (!allowed.has(req.user.role)) {
      next(
        new AppError(
          403,
          ERROR_CODES.FORBIDDEN,
          'You do not have permission to access this resource.',
        ),
      );
      return;
    }

    next();
  };
};

/**
 * Resolves and validates an operator's assigned branch exclusively from the
 * database user record — never from client query/body parameters.
 * Also verifies the assigned branch exists and is not INACTIVE.
 */
export const requireOperatorBranchScope: RequestHandler = async (
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    if (!req.user) {
      next(new AppError(401, ERROR_CODES.UNAUTHENTICATED, 'Authentication is required.'));
      return;
    }

    if (req.user.accountStatus !== ACCOUNT_STATUSES.ACTIVE) {
      next(
        new AppError(
          403,
          ERROR_CODES.ACCOUNT_INACTIVE,
          'Your account is suspended or deactivated.',
        ),
      );
      return;
    }

    if (req.user.role !== USER_ROLES.OPERATOR) {
      next(
        new AppError(
          403,
          ERROR_CODES.FORBIDDEN,
          'Operator privileges are required for this action.',
        ),
      );
      return;
    }

    if (!req.user.branchId) {
      next(
        new AppError(
          403,
          ERROR_CODES.BRANCH_UNAVAILABLE,
          'Operator account is not assigned to an active branch.',
        ),
      );
      return;
    }

    const branch = await Branch.findById(req.user.branchId).lean();
    if (!branch) {
      next(
        new AppError(
          403,
          ERROR_CODES.BRANCH_UNAVAILABLE,
          'Assigned branch is not available.',
        ),
      );
      return;
    }

    const branchStatus = (branch as { status?: unknown }).status;
    if (typeof branchStatus === 'string' && branchStatus !== 'ACTIVE') {
      next(
        new AppError(
          403,
          ERROR_CODES.BRANCH_UNAVAILABLE,
          'Assigned branch is currently inactive.',
        ),
      );
      return;
    }

    req.operatorBranchId = req.user.branchId;
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Reusable resource-level ownership helper for Customer-scoped records.
 * Returns 404 (not 403) when out-of-scope so resource existence is never leaked.
 */
export const assertCustomerOwnership = (user: AuthUser, ownerCustomerId: string): void => {
  if (user.role !== USER_ROLES.CUSTOMER || user.id !== ownerCustomerId) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Resource not found.');
  }
};

/**
 * Reusable branch-scope predicate builder for future Operator queries
 * (docs/system-architecture.md §5.3).
 */
export const buildOperatorBranchFilter = (branchId: string) => ({
  $or: [
    { originBranchId: branchId },
    { destinationBranchId: branchId },
    { currentBranchId: branchId },
  ],
});

/**
 * Reusable resource-level branch authorization helper for Operator actions.
 * Returns 404 when a parcel lies outside the operator's assigned branch.
 */
export const assertOperatorBranchAccess = (
  user: AuthUser,
  resourceBranches: {
    originBranchId?: string | null;
    destinationBranchId?: string | null;
    currentBranchId?: string | null;
  },
): void => {
  if (user.role !== USER_ROLES.OPERATOR || !user.branchId) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Resource not found.');
  }

  const branchId = user.branchId;
  const inScope =
    resourceBranches.originBranchId === branchId ||
    resourceBranches.destinationBranchId === branchId ||
    resourceBranches.currentBranchId === branchId;

  if (!inScope) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Resource not found.');
  }
};
