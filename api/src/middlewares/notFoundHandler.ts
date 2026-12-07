import type { Request, Response } from 'express';
import { sendError } from '../utils/response.js';

export const notFoundHandler = (_req: Request, res: Response): void => {
  sendError(res, 404, 'NOT_FOUND', 'Route not found.');
};
