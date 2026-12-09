import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';
import { ERROR_CODES, type DeliveryFailureReason, type ParcelStatus } from '../../constants/index.js';
import { AppError } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/response.js';
import {
  operatorService,
  type OperatorAction,
  type OperatorActor,
} from './operator.service.js';
import type {
  dashboardQuerySchema,
  operatorFailBodySchema,
  operatorListQuerySchema,
  operatorNoteBodySchema,
} from './operator.validation.js';

/**
 * Operator controllers. The branch always comes from
 * `req.operatorBranchId` (set by `requireOperatorBranchScope` from the
 * authenticated user record) — no client input can choose a branch.
 */

const requireOperatorActor = (req: Request): OperatorActor => {
  if (!req.user) {
    throw new AppError(401, ERROR_CODES.UNAUTHENTICATED, 'Authentication is required.');
  }
  if (!req.operatorBranchId) {
    throw new AppError(
      403,
      ERROR_CODES.BRANCH_UNAVAILABLE,
      'Operator account is not assigned to an active branch.',
    );
  }
  return {
    userId: req.user.id,
    branchId: req.operatorBranchId,
    requestId: req.requestId,
  };
};

const getDashboard = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const actor = requireOperatorActor(req);
    const query = req.query as unknown as z.infer<typeof dashboardQuerySchema>;
    const data = await operatorService.getOperatorDashboard({
      actor,
      from: query.from,
      to: query.to,
    });
    sendSuccess(res, data);
  } catch (error) {
    next(error);
  }
};

const listParcels = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const actor = requireOperatorActor(req);
    const query = req.query as unknown as z.infer<typeof operatorListQuerySchema>;
    const result = await operatorService.listOperatorParcels({
      actor,
      // `validate` parses for validation only, so defaults are applied here
      // (the query object keeps its raw values).
      view: query.view ?? 'at_branch',
      search: query.search,
      status: query.status as ParcelStatus | undefined,
      page: Number(query.page) || 1,
      limit: Number(query.limit) || 20,
      sort: query.sort ?? 'createdAt:desc',
    });
    sendSuccess(res, result.items, 200, result.meta);
  } catch (error) {
    next(error);
  }
};

/**
 * Shared handler for the note-taking transitions. `req.body` is validated by
 * the route's schema; a body-less POST arrives as `undefined` and is
 * normalised to `{}` (docs/api-design.md §5.10 allows `{}`).
 */
const runNoteAction =
  (action: OperatorAction) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const actor = requireOperatorActor(req);
      const body = (req.body ?? {}) as z.infer<typeof operatorNoteBodySchema>;
      const result = await operatorService.runOperatorAction({
        actor,
        parcelId: req.params.id as string,
        action,
        note: body?.note,
      });
      sendSuccess(res, result, 200);
    } catch (error) {
      next(error);
    }
  };

const failParcel = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const actor = requireOperatorActor(req);
    const body = req.body as z.infer<typeof operatorFailBodySchema>;
    const result = await operatorService.runOperatorAction({
      actor,
      parcelId: req.params.id as string,
      action: 'fail',
      reason: body.reason as DeliveryFailureReason,
      note: body.note,
    });
    sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
};

export const operatorController = {
  getDashboard,
  listParcels,
  receiveOrigin: runNoteAction('receive-origin'),
  dispatch: runNoteAction('dispatch'),
  receiveDestination: runNoteAction('receive-destination'),
  outForDelivery: runNoteAction('out-for-delivery'),
  failParcel,
  retry: runNoteAction('retry'),
  deliver: runNoteAction('deliver'),
};
