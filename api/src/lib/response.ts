import type { Response } from 'express';
import type { ErrorDetail } from './errors.js';

export interface ResponseMeta {
  page?: number;
  limit?: number;
  total?: number;
  totalPages?: number;
  [key: string]: unknown;
}

export const sendSuccess = <T>(
  res: Response,
  data: T,
  statusCode = 200,
  meta?: ResponseMeta,
): Response => {
  const body: { success: true; data: T; meta?: ResponseMeta; requestId: string } = {
    success: true,
    data,
    requestId: res.req.requestId,
  };

  if (meta) {
    body.meta = meta;
  }

  return res.status(statusCode).json(body);
};

export const sendError = (
  res: Response,
  statusCode: number,
  code: string,
  message: string,
  details?: ErrorDetail[],
): Response => {
  return res.status(statusCode).json({
    success: false,
    error: {
      code,
      message,
      ...(details && details.length > 0 ? { details } : {}),
    },
    requestId: res.req.requestId,
  });
};
