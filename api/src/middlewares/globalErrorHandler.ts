import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { ERROR_CODES } from '../constants/index.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { sendError } from '../utils/response.js';

interface DuplicateKeyError {
  code: number;
  keyValue?: Record<string, unknown>;
}

interface BodyParserError {
  type?: string;
}

const isDuplicateKeyError = (error: unknown): error is DuplicateKeyError =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  (error as { code?: unknown }).code === 11000;

/**
 * Single place where every error becomes the API envelope
 * (docs/api-design.md §7). Operational errors are returned as-is; anything
 * unrecognised is logged with its stack and reported as a generic 500 so
 * internals never leak to clients.
 */
export const globalErrorHandler = (
  error: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void => {
  if (res.headersSent) {
    return;
  }

  if (error instanceof AppError) {
    sendError(res, error.statusCode, error.code, error.message, error.details);
    return;
  }

  if (error instanceof ZodError) {
    const details = error.issues.map((issue) => ({
      field: issue.path.join('.') || undefined,
      message: issue.message,
    }));

    sendError(res, 400, ERROR_CODES.VALIDATION_ERROR, 'The submitted data is invalid.', details);
    return;
  }

  if (error instanceof mongoose.Error.ValidationError) {
    const details = Object.entries(error.errors).map(([field, issue]) => ({
      field,
      message: issue.message,
    }));

    sendError(res, 400, ERROR_CODES.VALIDATION_ERROR, 'The submitted data is invalid.', details);
    return;
  }

  if (isDuplicateKeyError(error)) {
    const fields = error.keyValue ? Object.keys(error.keyValue) : [];
    const details =
      fields.length > 0
        ? fields.map((field) => ({ field, message: 'Must be unique.' }))
        : undefined;

    sendError(
      res,
      409,
      ERROR_CODES.CONFLICT,
      'A record with the same unique value already exists.',
      details,
    );
    return;
  }

  if (error instanceof mongoose.Error.CastError) {
    sendError(res, 400, ERROR_CODES.INVALID_ID, `Invalid value for "${error.path}".`);
    return;
  }

  if (error instanceof SyntaxError && 'body' in error) {
    sendError(res, 400, ERROR_CODES.VALIDATION_ERROR, 'The request body is not valid JSON.');
    return;
  }

  if ((error as BodyParserError | null)?.type === 'entity.too.large') {
    sendError(res, 413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'The request body is too large.');
    return;
  }

  logger.error('unhandled_error', {
    requestId: req.requestId,
    method: req.method,
    path: req.originalUrl,
    message: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : undefined,
  });

  sendError(res, 500, ERROR_CODES.INTERNAL_ERROR, 'An unexpected error occurred.');
};
