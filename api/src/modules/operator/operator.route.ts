import express from 'express';
import type { RequestHandler } from 'express';
import { USER_ROLES } from '../../constants/index.js';
import {
  requireAuthenticated,
  requireOperatorBranchScope,
  requireRole,
} from '../../middlewares/auth.js';
import { operatorActionLimiter } from '../../middlewares/rateLimit.js';
import { validate } from '../../middlewares/validate.js';
import { operatorController } from './operator.controller.js';
import {
  dashboardQuerySchema,
  operatorFailBodySchema,
  operatorListQuerySchema,
  operatorNoteBodySchema,
  operatorParcelIdParamSchema,
} from './operator.validation.js';

/**
 * Operator routes (docs/api-design.md §3.4/§5.8–§5.10).
 *
 * Guard chain on every route: session → fresh account status → OPERATOR role
 * → fresh assigned-branch check (`requireOperatorBranchScope` resolves the
 * branch from the user record, never from input — security-plan §5.3/T5).
 * Actions additionally get the per-operator limiter (§11: 120/min/operator).
 */
const operatorRouter = express.Router();

operatorRouter.use(
  ...requireAuthenticated,
  requireRole(USER_ROLES.OPERATOR),
  requireOperatorBranchScope,
);

operatorRouter.get(
  '/dashboard',
  validate({ query: dashboardQuerySchema }),
  operatorController.getDashboard,
);

operatorRouter.get(
  '/parcels',
  validate({ query: operatorListQuerySchema }),
  operatorController.listParcels,
);

const actionRoute = (
  path: string,
  bodySchema: Parameters<typeof validate>[0]['body'],
  handler: RequestHandler,
): void => {
  operatorRouter.post(
    path,
    operatorActionLimiter,
    validate({ params: operatorParcelIdParamSchema, body: bodySchema }),
    handler,
  );
};

actionRoute('/parcels/:id/receive-origin', operatorNoteBodySchema, operatorController.receiveOrigin);
actionRoute('/parcels/:id/dispatch', operatorNoteBodySchema, operatorController.dispatch);
actionRoute(
  '/parcels/:id/receive-destination',
  operatorNoteBodySchema,
  operatorController.receiveDestination,
);
actionRoute(
  '/parcels/:id/out-for-delivery',
  operatorNoteBodySchema,
  operatorController.outForDelivery,
);
actionRoute('/parcels/:id/fail', operatorFailBodySchema, operatorController.failParcel);
actionRoute('/parcels/:id/retry', operatorNoteBodySchema, operatorController.retry);
actionRoute('/parcels/:id/deliver', operatorNoteBodySchema, operatorController.deliver);

export { operatorRouter as OperatorRoutes };
