import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response.js';
import { pricingService, type FeeQuoteInput } from './pricing.service.js';

/**
 * POST /api/v1/public/fee-quotes — thin transport layer only. Every pricing
 * decision lives in pricing.service.ts; this handler never computes fees.
 */
const calculateDeliveryFee = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const quote = await pricingService.quoteFee(req.body as FeeQuoteInput);
    sendSuccess(res, quote);
  } catch (error) {
    next(error);
  }
};

export const pricingController = {
  calculateDeliveryFee,
};
