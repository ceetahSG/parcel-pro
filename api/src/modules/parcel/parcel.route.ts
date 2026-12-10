import express from 'express';
import { USER_ROLES } from '../../constants/index.js';
import { requireAuthenticated, requireRole } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { parcelController } from './parcel.controller.js';
import {
  createParcelSchema,
  listParcelsQuerySchema,
  parcelIdParamSchema,
} from './parcel.validation.js';

const router = express.Router();

// Customer parcel endpoints (docs/api-design.md §3.3). Every route requires
// an authenticated, active CUSTOMER: session → fresh DB user → account status
// → role, before any validation or handler runs. The Idempotency-Key header
// is checked inside the create handler (documented precondition, §5.2).
router.post(
  '/',
  ...requireAuthenticated,
  requireRole(USER_ROLES.CUSTOMER),
  validate({ body: createParcelSchema }),
  parcelController.createParcel,
);

router.get(
  '/',
  ...requireAuthenticated,
  requireRole(USER_ROLES.CUSTOMER),
  validate({ query: listParcelsQuerySchema }),
  parcelController.listParcels,
);

// Dashboard summary + recent bookings (docs/api-design.md §3.3/§5.19).
// Registered before /:id so "dashboard" can never be read as an ObjectId.
router.get(
  '/dashboard',
  ...requireAuthenticated,
  requireRole(USER_ROLES.CUSTOMER),
  parcelController.getDashboard,
);

router.get(
  '/:id',
  ...requireAuthenticated,
  requireRole(USER_ROLES.CUSTOMER),
  validate({ params: parcelIdParamSchema }),
  parcelController.getParcelById,
);

// Owner-scoped tracking timeline (docs/api-design.md §3.3/§5.4). Same guard
// and param validation as the detail route; ownership is enforced inside the
// service (404 before any history row is read).
router.get(
  '/:id/tracking',
  ...requireAuthenticated,
  requireRole(USER_ROLES.CUSTOMER),
  validate({ params: parcelIdParamSchema }),
  parcelController.getTimeline,
);

// GET /:id/tracking, POST /:id/cancel and payment routes are intentionally
// not registered — timeline, cancellation and payments belong to later stages.

export const ParcelRoutes = router;
