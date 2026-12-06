import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { AppError } from '../lib/errors.js';
import { sendError } from '../lib/response.js';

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

    sendError(res, 400, 'VALIDATION_ERROR', 'The submitted data is invalid.', details);
    return;
  }

  if (error instanceof mongoose.Error.ValidationError) {
    const details = Object.entries(error.errors).map(([field, issue]) => ({
      field,
      message: issue.message,
    }));

    sendError(res, 400, 'VALIDATION_ERROR', 'The submitted data is invalid.', details);
    return;
  }

  if (isDuplicateKeyError(error)) {
    const fields = error.keyValue ? Object.keys(error.keyValue) : [];
    const details =
      fields.length > 0
        ? fields.map((field) => ({ field, message: 'Must be unique.' }))
        : undefined;

    sendError(res, 409, 'CONFLICT', 'A record with the same unique value already exists.', details);
    return;
  }

  if (error instanceof mongoose.Error.CastError) {
    sendError(res, 400, 'INVALID_ID', `Invalid value for "${error.path}".`);
    return;
  }

  if (error instanceof SyntaxError && 'body' in error) {
    sendError(res, 400, 'VALIDATION_ERROR', 'The request body is not valid JSON.');
    return;
  }

  if ((error as BodyParserError | null)?.type === 'entity.too.large') {
    sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'The request body is too large.');
    return;
  }

  const logMessage = error instanceof Error ? (error.stack ?? error.message) : String(error);
  console.error(`[${req.requestId}] Unhandled error:\n${logMessage}`);

  sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
};
