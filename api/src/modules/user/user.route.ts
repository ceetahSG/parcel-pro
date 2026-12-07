import express from 'express';
import { USER_ROLES } from '../../constants/index.js';
import { requireAuthenticated, requireRole } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { userController } from './user.controller.js';
import {
  createAdminSchema,
  createOperatorSchema,
  listUsersQuerySchema,
  updateOperatorSchema,
  updateProfileSchema,
  updateUserStatusSchema,
  userIdParamSchema,
} from './user.validation.js';

const meRouter = express.Router();

meRouter.get('/', ...requireAuthenticated, userController.getMe);
meRouter.patch(
  '/',
  ...requireAuthenticated,
  validate({ body: updateProfileSchema }),
  userController.updateMe,
);

const adminUserRouter = express.Router();

adminUserRouter.use(...requireAuthenticated, requireRole(USER_ROLES.ADMIN));

adminUserRouter.get(
  '/users',
  validate({ query: listUsersQuerySchema }),
  userController.listUsers,
);
adminUserRouter.get(
  '/users/:id',
  validate({ params: userIdParamSchema }),
  userController.getUserById,
);
adminUserRouter.patch(
  '/users/:id/status',
  validate({ params: userIdParamSchema, body: updateUserStatusSchema }),
  userController.updateUserStatus,
);

adminUserRouter.get(
  '/operators',
  validate({ query: listUsersQuerySchema }),
  userController.listOperators,
);
adminUserRouter.post(
  '/operators',
  validate({ body: createOperatorSchema }),
  userController.createOperator,
);
adminUserRouter.patch(
  '/operators/:id',
  validate({ params: userIdParamSchema, body: updateOperatorSchema }),
  userController.updateOperator,
);

adminUserRouter.post(
  '/admins',
  validate({ body: createAdminSchema }),
  userController.createAdmin,
);

export const MeRoutes = meRouter;
export const AdminUserRoutes = adminUserRouter;
