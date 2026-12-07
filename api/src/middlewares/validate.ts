import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodType } from 'zod';
import { ERROR_CODES } from '../constants/index.js';
import { AppError } from '../utils/errors.js';
import { hasMongoOperatorKeys } from '../utils/validation.js';

export interface ValidationSchemas {
  body?: ZodType;
  params?: ZodType;
  query?: ZodType;
}

/**
 * Route-boundary validation with Zod (docs/system-architecture.md §6).
 *
 * - Rejects MongoDB operator keys (`$`-prefixed or dotted keys) in any input.
 * - `body` is replaced by the parsed value, so unknown keys are stripped
 *   (or rejected by a `.strict()` schema).
 * - `params` and `query` are validated in place; they are only read after
 *   this middleware, so no reassignment is needed.
 *
 * A `ZodError` is forwarded to the global error handler, which maps it to
 * `400 VALIDATION_ERROR` with per-field details.
 */
export const validate = (schemas: ValidationSchemas): RequestHandler => {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (
        hasMongoOperatorKeys(req.body) ||
        hasMongoOperatorKeys(req.params) ||
        hasMongoOperatorKeys(req.query)
      ) {
        next(
          new AppError(
            400,
            ERROR_CODES.VALIDATION_ERROR,
            'Request input contains prohibited operator keys.',
          ),
        );
        return;
      }

      if (schemas.body) {
        req.body = schemas.body.parse(req.body);
      }
      if (schemas.params) {
        schemas.params.parse(req.params);
      }
      if (schemas.query) {
        schemas.query.parse(req.query);
      }
      next();
    } catch (error) {
      next(error);
    }
  };
};
