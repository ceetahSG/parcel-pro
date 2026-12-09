import express from 'express';
import { USER_ROLES } from '../../constants/index.js';
import { requireAuthenticated, requireRole } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { reportsController } from './reports.controller.js';
import {
  branchPerformanceQuerySchema,
  parcelReportExportQuerySchema,
  parcelReportQuerySchema,
  paymentReportExportQuerySchema,
  paymentReportQuerySchema,
  reportsPeriodQuerySchema,
} from './reports.validation.js';

const reportsRouter = express.Router();

reportsRouter.use(...requireAuthenticated, requireRole(USER_ROLES.ADMIN));

reportsRouter.get(
  '/analytics',
  validate({ query: reportsPeriodQuerySchema }),
  reportsController.getAnalytics,
);

reportsRouter.get(
  '/parcels',
  validate({ query: parcelReportQuerySchema }),
  reportsController.getParcelReport,
);
reportsRouter.get(
  '/parcels/export',
  validate({ query: parcelReportExportQuerySchema }),
  reportsController.exportParcelReport,
);

reportsRouter.get(
  '/branches',
  validate({ query: branchPerformanceQuerySchema }),
  reportsController.getBranchPerformance,
);
reportsRouter.get(
  '/branches/export',
  validate({ query: branchPerformanceQuerySchema }),
  reportsController.exportBranchPerformance,
);

reportsRouter.get(
  '/payments',
  validate({ query: paymentReportQuerySchema }),
  reportsController.getPaymentReport,
);
reportsRouter.get(
  '/payments/export',
  validate({ query: paymentReportExportQuerySchema }),
  reportsController.exportPaymentReport,
);

export const ReportsRoutes = reportsRouter;
