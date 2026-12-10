import { Router } from 'express';
import mongoose from 'mongoose';
import type { Request, Response } from 'express';
import env from '../config/env.js';
import { API_VERSION } from '../constants/index.js';
import { sendSuccess } from '../utils/response.js';
import { AuthRoutes } from '../modules/auth/auth.route.js';
import { BranchRoutes } from '../modules/branch/branch.route.js';
import { OperatorRoutes } from '../modules/operator/operator.route.js';
import {
  OperatorPaymentRoutes,
  ParcelPaymentRoutes,
  PaymentStatusRoutes,
  SSLCommerzWebhookRoutes,
} from '../modules/payment/payment.route.js';
import { ParcelRoutes } from '../modules/parcel/parcel.route.js';
import { FeeQuoteRoutes } from '../modules/pricing/pricing.route.js';
import { PublicTrackingRoutes } from '../modules/tracking/publicTracking.route.js';
import { AdminUserRoutes, MeRoutes } from '../modules/user/user.route.js';
import { AdminRoutes } from '../modules/admin/admin.route.js';
import { ReportsRoutes } from '../modules/reports/reports.route.js';

const router = Router();

/**
 * GET /api/v1/health — API, database and environment status.
 * Contains no secrets, connection strings or system details beyond the
 * environment name (docs/api-design.md §3.1).
 */
router.get('/health', (_req: Request, res: Response) => {
  sendSuccess(res, {
    status: 'ok',
    database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    environment: env.NODE_ENV,
    version: API_VERSION,
    timestamp: new Date().toISOString(),
  });
});

router.use('/auth', AuthRoutes);
router.use('/me', MeRoutes);
router.use('/admin/reports', ReportsRoutes);
router.use('/admin', AdminUserRoutes);
router.use('/admin', AdminRoutes);
router.use('/public/branches', BranchRoutes);
router.use('/public/fee-quotes', FeeQuoteRoutes);
router.use('/public/track', PublicTrackingRoutes);
router.use('/parcels', ParcelRoutes);
router.use('/', ParcelPaymentRoutes);
router.use('/operator', OperatorPaymentRoutes);
router.use('/', PaymentStatusRoutes);
router.use('/webhooks/sslcommerz', SSLCommerzWebhookRoutes);
router.use('/operator', OperatorRoutes);

export default router;
