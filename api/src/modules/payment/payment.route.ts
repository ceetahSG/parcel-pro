import express from 'express';
import { USER_ROLES } from '../../constants/index.js';
import { requireAuthenticated, requireOperatorBranchScope, requireRole } from '../../middlewares/auth.js';
import { paymentActionLimiter, paymentWebhookLimiter } from '../../middlewares/rateLimit.js';
import { validate } from '../../middlewares/validate.js';
import { paymentController } from './payment.controller.js';
import {
  codCollectionBodySchema,
  initiatePaymentBodySchema,
  parcelPaymentParamSchema,
  paymentIdParamSchema,
} from './payment.validation.js';

const initiationRouter = express.Router();
initiationRouter.post(
  '/parcels/:id/payments',
  ...requireAuthenticated,
  requireRole(USER_ROLES.CUSTOMER),
  paymentActionLimiter,
  validate({
    params: parcelPaymentParamSchema,
    body: initiatePaymentBodySchema,
  }),
  paymentController.initiate,
);

const statusRouter = express.Router();
statusRouter.get(
  '/payments/:id',
  ...requireAuthenticated,
  requireRole(USER_ROLES.CUSTOMER, USER_ROLES.ADMIN),
  validate({ params: paymentIdParamSchema }),
  paymentController.getStatus,
);

const operatorPaymentRouter = express.Router();
operatorPaymentRouter.use(
  ...requireAuthenticated,
  requireRole(USER_ROLES.OPERATOR),
  requireOperatorBranchScope,
);
operatorPaymentRouter.post(
  '/parcels/:id/cod-collection',
  paymentActionLimiter,
  validate({
    params: parcelPaymentParamSchema,
    body: codCollectionBodySchema,
  }),
  paymentController.collectCod,
);

const webhookRouter = express.Router();
webhookRouter.post('/ipn', paymentWebhookLimiter, paymentController.ipn);
webhookRouter.post('/success', paymentWebhookLimiter, paymentController.success);
webhookRouter.post('/fail', paymentWebhookLimiter, paymentController.fail);
webhookRouter.post('/cancel', paymentWebhookLimiter, paymentController.cancel);

export {
  initiationRouter as ParcelPaymentRoutes,
  statusRouter as PaymentStatusRoutes,
  operatorPaymentRouter as OperatorPaymentRoutes,
  webhookRouter as SSLCommerzWebhookRoutes,
};
