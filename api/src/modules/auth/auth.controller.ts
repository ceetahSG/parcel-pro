import type { Request, Response } from 'express';
import { ERROR_CODES } from '../../constants/index.js';
import { AppError } from '../../utils/errors.js';
import { sendSuccess } from '../../utils/response.js';
import { authService } from './auth.service.js';
import { toSafeUserDto } from './auth.types.js';

const getAuthConfig = (_req: Request, res: Response): void => {
  sendSuccess(res, authService.getPublicAuthConfig());
};

const getCurrentSession = (req: Request, res: Response): void => {
  if (!req.user || !req.authSession) {
    throw new AppError(401, ERROR_CODES.UNAUTHENTICATED, 'Authentication is required.');
  }

  sendSuccess(res, {
    user: toSafeUserDto(req.user),
    session: {
      id: req.authSession.id,
      expiresAt: req.authSession.expiresAt.toISOString(),
    },
  });
};

export const authController = {
  getAuthConfig,
  getCurrentSession,
};
