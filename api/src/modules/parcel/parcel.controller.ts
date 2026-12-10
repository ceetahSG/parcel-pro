import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';
import { ERROR_CODES } from '../../constants/index.js';
import { AppError } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/response.js';
import { parcelService, type CreateParcelInput } from './parcel.service.js';
import { idempotencyKeySchema } from './parcel.validation.js';
import type { listParcelsQuerySchema } from './parcel.validation.js';
import { getLatestPrepaidPaymentSummary } from '../payment/payment.service.js';

const requireSessionUser = (req: Request) => {
  if (!req.user) {
    throw new AppError(401, ERROR_CODES.UNAUTHENTICATED, 'Authentication is required.');
  }
  return req.user;
};

const createParcel = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const user = requireSessionUser(req);

    // Required Idempotency-Key header (UUID) → parcels.clientRequestId.
    const rawKey = req.headers['idempotency-key'];
    const parsedKey = idempotencyKeySchema.safeParse(
      Array.isArray(rawKey) ? rawKey[0] : rawKey,
    );
    if (!parsedKey.success) {
      throw new AppError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        'Idempotency-Key header is required and must be a UUID.',
        [
          {
            field: 'Idempotency-Key',
            message: 'Idempotency-Key header is required and must be a UUID.',
          },
        ],
      );
    }

    const outcome = await parcelService.createBooking(req.body as CreateParcelInput, {
      user,
      clientRequestId: parsedKey.data,
      requestId: req.requestId,
    });

    // 201 for a new booking; 200 when the Idempotency-Key replayed the
    // original parcel (docs/api-design.md §5.2 allows both).
    sendSuccess(res, outcome.response, outcome.created ? 201 : 200);
  } catch (error) {
    next(error);
  }
};

const listParcels = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const user = requireSessionUser(req);
    const query = req.query as unknown as z.infer<typeof listParcelsQuerySchema>;
    const result = await parcelService.listOwnParcels(user.id, {
      status: query.status,
      page: Number(query.page) || 1,
      limit: Number(query.limit) || 20,
    });
    sendSuccess(res, result.items, 200, result.meta);
  } catch (error) {
    next(error);
  }
};

/**
 * GET /parcels/dashboard — summary counts + recent bookings for the
 * session customer (docs/api-design.md §3.3/§5.19). Owner-scoped by
 * construction: both reads are keyed on the session user id.
 */
const getDashboard = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const user = requireSessionUser(req);
    const result = await parcelService.getCustomerDashboard(user.id);
    sendSuccess(res, result);
  } catch (error) {
    next(error);
  }
};

const getParcelById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const user = requireSessionUser(req);
    const parcel = await parcelService.getOwnParcel(user.id, req.params.id as string);
    const latestPayment = await getLatestPrepaidPaymentSummary({
      parcelId: parcel.id,
      customerId: user.id,
    });
    sendSuccess(res, { ...parcel, latestPayment });
  } catch (error) {
    next(error);
  }
};

const getTimeline = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const user = requireSessionUser(req);
    const timeline = await parcelService.getOwnTimeline(user.id, req.params.id as string);
    sendSuccess(res, timeline);
  } catch (error) {
    next(error);
  }
};

export const parcelController = {
  createParcel,
  listParcels,
  getDashboard,
  getParcelById,
  getTimeline,
};
