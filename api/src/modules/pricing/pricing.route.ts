import express from 'express';
import { validate } from '../../middlewares/validate.js';
import { pricingController } from './pricing.controller.js';
import { feeQuoteSchema } from './pricing.validation.js';

const router = express.Router();

// Public delivery-fee calculator (docs/api-design.md §5.1). Read-only: it
// never creates a parcel or payment. Covered by the global /api/v1 rate
// limiter; no auth — quotes are pre-booking public information.
router.post('/', validate({ body: feeQuoteSchema }), pricingController.calculateDeliveryFee);

export const FeeQuoteRoutes = router;
