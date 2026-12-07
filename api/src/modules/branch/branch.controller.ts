import type { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response.js';
import { branchService } from './branch.service.js';

const getAllBranches = async (
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const result = await branchService.getAllBranches();
    sendSuccess(res, result);
  } catch (error) {
    next(error);
  }
};

const createBranch = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const result = await branchService.createBranch(req.body);
    sendSuccess(res, result, 201);
  } catch (error) {
    next(error);
  }
};

const getBranchByCode = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const { branchCode } = req.params as { branchCode: string };
    const result = await branchService.getBranchByCode(branchCode);
    sendSuccess(res, result);
  } catch (error) {
    next(error);
  }
};

export const branchController = {
  getAllBranches,
  createBranch,
  getBranchByCode,
};
