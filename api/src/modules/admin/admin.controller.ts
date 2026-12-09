import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response.js';
import { adminService } from './admin.service.js';
import type {
  adminBranchListQuerySchema,
  adminBranchStatusSchema,
  adminDashboardQuerySchema,
  adminIdParamSchema,
  adminParcelListQuerySchema,
  adminPaymentListQuerySchema,
  createBranchSchema,
  updateBranchSchema,
} from './admin.validation.js';
import type { z } from 'zod';

/**
 * Admin controllers (docs/api-design.md §3.5). Every route is guarded by
 * `requireAuthenticated + requireRole(ADMIN)` before reaching this layer;
 * inputs arrive pre-validated (`.strict()` bodies, whitelisted queries).
 */
const getDashboard = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const query = req.query as unknown as z.infer<typeof adminDashboardQuerySchema>;
    const result = await adminService.getAdminDashboard({ from: query.from, to: query.to });
    sendSuccess(res, result);
  } catch (error) {
    next(error);
  }
};

const listBranches = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    // `validate` parses the query but does not replace it (repo convention),
    // so coercion defaults are applied here — same as user.controller.
    const raw = req.query as unknown as z.infer<typeof adminBranchListQuerySchema>;
    const query = { ...raw, page: Number(raw.page) || 1, limit: Number(raw.limit) || 20 };
    const result = await adminService.listBranches(query);
    sendSuccess(res, result.items, 200, result.meta);
  } catch (error) {
    next(error);
  }
};

const createBranch = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const body = req.body as z.infer<typeof createBranchSchema>;
    const result = await adminService.createBranch(body);
    sendSuccess(res, result, 201);
  } catch (error) {
    next(error);
  }
};

const getBranch = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { id } = req.params as z.infer<typeof adminIdParamSchema>;
    const result = await adminService.getBranchDetail(id);
    sendSuccess(res, result);
  } catch (error) {
    next(error);
  }
};

const updateBranch = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { id } = req.params as z.infer<typeof adminIdParamSchema>;
    const body = req.body as z.infer<typeof updateBranchSchema>;
    const result = await adminService.updateBranch(id, body);
    sendSuccess(res, result);
  } catch (error) {
    next(error);
  }
};

const setBranchStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { id } = req.params as z.infer<typeof adminIdParamSchema>;
    const body = req.body as z.infer<typeof adminBranchStatusSchema>;
    const result = await adminService.setBranchStatus(id, body.status);
    sendSuccess(res, result);
  } catch (error) {
    next(error);
  }
};

const listParcels = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const raw = req.query as unknown as z.infer<typeof adminParcelListQuerySchema>;
    const query = {
      ...raw,
      page: Number(raw.page) || 1,
      limit: Number(raw.limit) || 20,
      sort: raw.sort ?? 'createdAt:desc',
    };
    const result = await adminService.listParcels(query);
    sendSuccess(res, result.items, 200, result.meta);
  } catch (error) {
    next(error);
  }
};

const getParcel = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { id } = req.params as z.infer<typeof adminIdParamSchema>;
    const result = await adminService.getParcelDetail(id);
    sendSuccess(res, result);
  } catch (error) {
    next(error);
  }
};

const listPayments = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const raw = req.query as unknown as z.infer<typeof adminPaymentListQuerySchema>;
    const query = { ...raw, page: Number(raw.page) || 1, limit: Number(raw.limit) || 20 };
    const result = await adminService.listPayments(query);
    sendSuccess(res, result.items, 200, { ...result.meta, period: result.period });
  } catch (error) {
    next(error);
  }
};

const getPayment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { id } = req.params as z.infer<typeof adminIdParamSchema>;
    const result = await adminService.getPaymentDetail(id);
    sendSuccess(res, result);
  } catch (error) {
    next(error);
  }
};

export const adminController = {
  getDashboard,
  listBranches,
  createBranch,
  getBranch,
  updateBranch,
  setBranchStatus,
  listParcels,
  getParcel,
  listPayments,
  getPayment,
};
