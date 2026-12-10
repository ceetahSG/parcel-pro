import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response.js';
import { publicTrackingService } from './publicTracking.service.js';

/**
 * GET /api/v1/public/track/:trackingId (docs/api-design.md §5.20).
 * The response is a public projection only, so it is explicitly marked
 * `no-store` (security-plan §6.3) — a shared cache must never re-serve it
 * keyed incorrectly, and the data is per-request anyway.
 */
const track = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = await publicTrackingService.getPublicTracking(String(req.params.trackingId));
    res.set('Cache-Control', 'no-store');
    sendSuccess(res, result);
  } catch (error) {
    next(error);
  }
};

export const publicTrackingController = {
  track,
};
