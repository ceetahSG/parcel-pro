import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';
import { sendSuccess } from '../../utils/response.js';
import { reportsService } from './reports.service.js';
import type {
  branchPerformanceQuerySchema,
  parcelReportExportQuerySchema,
  parcelReportQuerySchema,
  paymentReportExportQuerySchema,
  paymentReportQuerySchema,
  reportsPeriodQuerySchema,
} from './reports.validation.js';

const streamCsvResponse = async (
  res: Response,
  filename: string,
  rows: AsyncIterable<string>,
): Promise<void> => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  for await (const chunk of rows) {
    res.write(chunk);
  }
  res.end();
};

const getAnalytics = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const query = req.query as unknown as z.infer<typeof reportsPeriodQuerySchema>;
    const result = await reportsService.getAnalyticsDashboard({
      from: query.from,
      to: query.to,
    });
    sendSuccess(res, result);
  } catch (error) {
    next(error);
  }
};

const getParcelReport = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const raw = req.query as unknown as z.infer<typeof parcelReportQuerySchema>;
    const result = await reportsService.getParcelReport({
      ...raw,
      page: Number(raw.page) || 1,
      limit: Number(raw.limit) || 20,
      sort: raw.sort ?? 'createdAt:desc',
    });
    sendSuccess(res, result.items, 200, {
      ...result.meta,
      period: result.period,
      summary: result.summary,
    });
  } catch (error) {
    next(error);
  }
};

const exportParcelReport = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const raw = req.query as unknown as z.infer<typeof parcelReportExportQuerySchema>;
    const rows = reportsService.exportParcelReportCsv({
      ...raw,
      sort: raw.sort ?? 'createdAt:desc',
    });
    await streamCsvResponse(res, 'parcelpro-parcel-report.csv', rows);
  } catch (error) {
    next(error);
  }
};

const getBranchPerformance = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const query = req.query as unknown as z.infer<typeof branchPerformanceQuerySchema>;
    const result = await reportsService.getBranchPerformanceReport(query);
    sendSuccess(res, result);
  } catch (error) {
    next(error);
  }
};

const exportBranchPerformance = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const query = req.query as unknown as z.infer<typeof branchPerformanceQuerySchema>;
    const rows = reportsService.exportBranchPerformanceCsv(query);
    await streamCsvResponse(res, 'parcelpro-branch-performance.csv', rows);
  } catch (error) {
    next(error);
  }
};

const getPaymentReport = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const raw = req.query as unknown as z.infer<typeof paymentReportQuerySchema>;
    const result = await reportsService.getPaymentReport({
      ...raw,
      page: Number(raw.page) || 1,
      limit: Number(raw.limit) || 20,
    });
    sendSuccess(res, result.items, 200, {
      ...result.meta,
      period: result.period,
      summary: result.summary,
    });
  } catch (error) {
    next(error);
  }
};

const exportPaymentReport = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const raw = req.query as unknown as z.infer<typeof paymentReportExportQuerySchema>;
    const rows = reportsService.exportPaymentReportCsv(raw);
    await streamCsvResponse(res, 'parcelpro-payment-report.csv', rows);
  } catch (error) {
    next(error);
  }
};

export const reportsController = {
  getAnalytics,
  getParcelReport,
  exportParcelReport,
  getBranchPerformance,
  exportBranchPerformance,
  getPaymentReport,
  exportPaymentReport,
};
