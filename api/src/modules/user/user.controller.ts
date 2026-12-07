import type { NextFunction, Request, Response } from 'express';
import { ERROR_CODES, USER_ROLES } from '../../constants/index.js';
import { AppError } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/response.js';
import { userService } from './user.service.js';
import type {
  createAdminSchema,
  createOperatorSchema,
  listUsersQuerySchema,
  updateOperatorSchema,
  updateProfileSchema,
  updateUserStatusSchema,
} from './user.validation.js';
import type { z } from 'zod';

const requireSessionUser = (req: Request) => {
  if (!req.user) {
    throw new AppError(401, ERROR_CODES.UNAUTHENTICATED, 'Authentication is required.');
  }
  return req.user;
};

const getMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const user = requireSessionUser(req);
    const profile = await userService.getOwnProfile(user.id);
    sendSuccess(res, profile);
  } catch (error) {
    next(error);
  }
};

const updateMe = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const user = requireSessionUser(req);
    const payload = req.body as z.infer<typeof updateProfileSchema>;
    const updated = await userService.updateOwnProfile(user.id, payload);
    sendSuccess(res, updated);
  } catch (error) {
    next(error);
  }
};

const listUsers = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const query = req.query as unknown as z.infer<typeof listUsersQuerySchema>;
    const result = await userService.listUsers({
      role: query.role,
      accountStatus: query.accountStatus,
      branchId: query.branchId,
      search: query.search,
      page: Number(query.page) || 1,
      limit: Number(query.limit) || 20,
    });
    sendSuccess(res, result.items, 200, result.meta);
  } catch (error) {
    next(error);
  }
};

const getUserById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { id } = req.params as { id: string };
    const user = await userService.getUserByIdForAdmin(id);
    sendSuccess(res, user);
  } catch (error) {
    next(error);
  }
};

const updateUserStatus = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const actor = requireSessionUser(req);
    const { id } = req.params as { id: string };
    const payload = req.body as z.infer<typeof updateUserStatusSchema>;
    const updated = await userService.updateUserStatus(id, payload, actor.id);
    sendSuccess(res, updated);
  } catch (error) {
    next(error);
  }
};

const listOperators = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const query = req.query as unknown as z.infer<typeof listUsersQuerySchema>;
    const result = await userService.listUsers({
      role: USER_ROLES.OPERATOR,
      accountStatus: query.accountStatus,
      branchId: query.branchId,
      search: query.search,
      page: Number(query.page) || 1,
      limit: Number(query.limit) || 20,
    });
    sendSuccess(res, result.items, 200, result.meta);
  } catch (error) {
    next(error);
  }
};

const createOperator = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const payload = req.body as z.infer<typeof createOperatorSchema>;
    const created = await userService.createOperator(payload);
    sendSuccess(res, created, 201);
  } catch (error) {
    next(error);
  }
};

const updateOperator = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const actor = requireSessionUser(req);
    const { id } = req.params as { id: string };
    const payload = req.body as z.infer<typeof updateOperatorSchema>;
    const updated = await userService.updateOperator(id, payload, actor.id);
    sendSuccess(res, updated);
  } catch (error) {
    next(error);
  }
};

const createAdmin = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const payload = req.body as z.infer<typeof createAdminSchema>;
    const created = await userService.createAdmin(payload);
    sendSuccess(res, created, 201);
  } catch (error) {
    next(error);
  }
};

export const userController = {
  getMe,
  updateMe,
  listUsers,
  getUserById,
  updateUserStatus,
  listOperators,
  createOperator,
  updateOperator,
  createAdmin,
};
