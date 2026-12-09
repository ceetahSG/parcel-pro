import express from 'express';
import { USER_ROLES } from '../../constants/index.js';
import { requireAuthenticated, requireRole } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { adminController } from './admin.controller.js';
import {
  adminBranchListQuerySchema,
  adminBranchStatusSchema,
  adminDashboardQuerySchema,
  adminIdParamSchema,
  adminParcelListQuerySchema,
  adminPaymentListQuerySchema,
  createBranchSchema,
  updateBranchSchema,
} from './admin.validation.js';

/**
 * Admin routes (docs/api-design.md §3.5, §5.11–§5.15).
 *
 * Guard chain on every route: session → fresh account status → ADMIN role
 * (backend enforcement, independent of any client-side route guard).
 * This router is read+write for branches and read-only for parcels/payments:
 * no parcel-status mutation and no payment mutation exists here — admin
 * intervention is limited to what business rules explicitly allow (ADM-05,
 * ADM-06; Q-11 still open for oversight cancellation).
 */
const adminRouter = express.Router();

adminRouter.use(...requireAuthenticated, requireRole(USER_ROLES.ADMIN));

adminRouter.get(
  '/dashboard',
  validate({ query: adminDashboardQuerySchema }),
  adminController.getDashboard,
);

// Branches (ADM-02) — list/create/detail/edit/status; no delete route exists.
adminRouter.get(
  '/branches',
  validate({ query: adminBranchListQuerySchema }),
  adminController.listBranches,
);
adminRouter.post('/branches', validate({ body: createBranchSchema }), adminController.createBranch);
adminRouter.get(
  '/branches/:id',
  validate({ params: adminIdParamSchema }),
  adminController.getBranch,
);
adminRouter.patch(
  '/branches/:id',
  validate({ params: adminIdParamSchema, body: updateBranchSchema }),
  adminController.updateBranch,
);
adminRouter.patch(
  '/branches/:id/status',
  validate({ params: adminIdParamSchema, body: adminBranchStatusSchema }),
  adminController.setBranchStatus,
);

// Parcels (ADM-05) — inspection only.
adminRouter.get(
  '/parcels',
  validate({ query: adminParcelListQuerySchema }),
  adminController.listParcels,
);
adminRouter.get(
  '/parcels/:id',
  validate({ params: adminIdParamSchema }),
  adminController.getParcel,
);

// Payments (ADM-06) — read-only monitoring; no write route is registered.
adminRouter.get(
  '/payments',
  validate({ query: adminPaymentListQuerySchema }),
  adminController.listPayments,
);
adminRouter.get(
  '/payments/:id',
  validate({ params: adminIdParamSchema }),
  adminController.getPayment,
);

export const AdminRoutes = adminRouter;
