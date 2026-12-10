import express, { type Application, type Request, type Response } from 'express';
import cors from 'cors';
import * as helmet from 'helmet';
import mongoose from 'mongoose';
import { ERROR_CODES } from './constants/index.js';
import env from './config/env.js';
import { sendError, sendSuccess } from './utils/response.js';
import { globalErrorHandler } from './middlewares/globalErrorHandler.js';
import { notFoundHandler } from './middlewares/notFoundHandler.js';
import { originCheck } from './middlewares/originCheck.js';
import { apiRateLimiter, authRateLimiter } from './middlewares/rateLimit.js';
import { instanceReady } from './middlewares/instanceReady.js';
import { requestLogger } from './middlewares/requestLogger.js';
import { requestId } from './middlewares/requestId.js';
import { authRouteHandler } from './modules/auth/auth.handler.js';
import router from './routes/index.js';

const app: Application = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);

// Order matters (docs/security-plan.md §17.2):
// requestId → instanceReady (Vercel only) → helmet → cors → requestLogger →
// originCheck → Better Auth (/api/auth/*splat before body parsers) →
// body parsers → rate-limited /api/v1 routers → notFound → globalErrorHandler.
app.use(requestId);

// On Vercel each function instance must connect MongoDB and initialize
// Better Auth before traffic arrives (docs/vercel-deployment-audit.md
// C1/C2). Locally, src/server.ts awaits the same startup before
// app.listen, and the test suite runs without a database — so the gate is
// installed only when the VERCEL environment variable is present.
if (process.env.VERCEL) {
  app.use(instanceReady);
}

app.use(helmet.default());
app.use(
  cors({
    origin: env.CORS_ORIGINS,
    credentials: true,
  }),
);
app.use(requestLogger);
app.use(originCheck);

app.all('/api/auth/*splat', authRateLimiter, authRouteHandler);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Liveness probe: process is up. No system details.
app.get('/health', (_req: Request, res: Response) => {
  sendSuccess(res, {
    status: 'ok',
    uptimeSeconds: Math.round(process.uptime()),
  });
});

// Readiness probe: only reports ready when the database is reachable.
app.get('/health/ready', (_req: Request, res: Response) => {
  if (mongoose.connection.readyState !== 1) {
    sendError(res, 503, ERROR_CODES.SERVICE_UNAVAILABLE, 'The database is not ready.');
    return;
  }

  sendSuccess(res, {
    status: 'ready',
    database: 'up',
  });
});

app.get('/', (_req: Request, res: Response) => {
  sendSuccess(res, {
    name: 'ParcelPro API',
    version: 'v1',
  });
});

app.use('/api/v1', apiRateLimiter, router);

app.use(notFoundHandler);
app.use(globalErrorHandler);

export default app;
