import express from 'express';
import { publicTrackingLimiter } from '../../middlewares/rateLimit.js';
import { validate } from '../../middlewares/validate.js';
import { publicTrackingController } from './publicTracking.controller.js';
import { publicTrackingParamSchema } from './tracking.validation.js';

const router = express.Router();

// Public tracking projection (docs/api-design.md §3.2/§5.20). No auth: the
// Tracking ID is the bearer secret (security-plan §6). The strict per-IP
// limiter (§11: 30/min) runs before validation so probes are cheap to
// reject; the global /api/v1 limiter still applies on top.
router.get(
  '/:trackingId',
  publicTrackingLimiter,
  validate({ params: publicTrackingParamSchema }),
  publicTrackingController.track,
);

export const PublicTrackingRoutes = router;
