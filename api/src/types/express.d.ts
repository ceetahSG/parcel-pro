import 'express';
import type { AuthSession, AuthUser } from '../modules/auth/auth.types.js';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      user?: AuthUser;
      authSession?: AuthSession;
      operatorBranchId?: string;
    }
  }
}

export {};
