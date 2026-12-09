import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';
import { ERROR_CODES, type PaymentEventType } from '../../constants/index.js';
import env from '../../config/env.js';
import { AppError } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/response.js';
import { idempotencyKeySchema } from '../parcel/parcel.validation.js';
import {
  collectCodPayment,
  getPaymentStatus,
  handleGatewayCallback,
  initiatePrepaidPayment,
} from './payment.service.js';
import type { codCollectionBodySchema } from './payment.validation.js';

const requireUser = (req: Request) => {
  if (!req.user) {
    throw new AppError(401, ERROR_CODES.UNAUTHENTICATED, 'Authentication is required.');
  }
  return req.user;
};

const initiate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const user = requireUser(req);
    const keyHeader = req.headers['idempotency-key'];
    const key = Array.isArray(keyHeader) ? keyHeader[0] : keyHeader;
    const parsedKey = idempotencyKeySchema.safeParse(key);
    if (!parsedKey.success) {
      throw new AppError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        'Idempotency-Key header is required and must be a UUID.',
        [{ field: 'Idempotency-Key', message: 'A UUID idempotency key is required.' }],
      );
    }

    const data = await initiatePrepaidPayment({
      parcelId: req.params.id as string,
      customer: user,
      idempotencyKey: parsedKey.data,
    });
    sendSuccess(res, data, 201);
  } catch (error) {
    next(error);
  }
};

const getStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const user = requireUser(req);
    const data = await getPaymentStatus({
      paymentId: req.params.id as string,
      user,
    });
    sendSuccess(res, data);
  } catch (error) {
    next(error);
  }
};

const handleCallback =
  (eventType: PaymentEventType, ipn = false) =>
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await handleGatewayCallback({
        eventType,
        payload: req.body,
      });
      if (ipn) {
        res.status(200).type('text/plain').send('OK');
        return;
      }

      if (!env.FRONTEND_URL) {
        throw new AppError(
          503,
          ERROR_CODES.CONFIGURATION_ERROR,
          'Payment return URL is not configured.',
        );
      }
      const destination = result.parcelId
        ? `${env.FRONTEND_URL}/customer/parcels/${encodeURIComponent(result.parcelId)}?payment=return`
        : `${env.FRONTEND_URL}/customer/parcels?payment=return`;
      res.redirect(303, destination);
    } catch (error) {
      next(error);
    }
  };

const collectCod = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const user = requireUser(req);
    if (!req.operatorBranchId) {
      throw new AppError(
        403,
        ERROR_CODES.BRANCH_UNAVAILABLE,
        'Operator account is not assigned to an active branch.',
      );
    }
    const body = req.body as z.infer<typeof codCollectionBodySchema>;
    const data = await collectCodPayment({
      parcelId: req.params.id as string,
      actor: { userId: user.id, branchId: req.operatorBranchId },
      collectedAmountPoisha: body.collectedAmountPoisha,
    });
    sendSuccess(res, data, 201);
  } catch (error) {
    next(error);
  }
};

export const paymentController = {
  initiate,
  getStatus,
  ipn: handleCallback('IPN', true),
  success: handleCallback('SUCCESS_RETURN'),
  fail: handleCallback('FAIL_RETURN'),
  cancel: handleCallback('CANCEL_RETURN'),
  collectCod,
};
