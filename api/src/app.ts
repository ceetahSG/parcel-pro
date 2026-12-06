import express, { type Application, type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import mongoose from 'mongoose';
import env from './config/env.js';
import { sendError, sendSuccess } from './lib/response.js';
import { globalErrorHandler } from './middlewares/globalErrorHandler.js';
import { notFoundHandler } from './middlewares/notFoundHandler.js';
import { requestId } from './middlewares/requestId.js';
import router from './routes/index.js';

const app: Application = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(requestId);
app.use(helmet());
app.use(
  cors({
    origin: env.TRUSTED_ORIGINS,
    credentials: true,
  }),
);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

app.get('/health', (_req: Request, res: Response) => {
  sendSuccess(res, {
    status: 'ok',
    uptimeSeconds: Math.round(process.uptime()),
  });
});

app.get('/health/ready', (_req: Request, res: Response) => {
  const databaseUp = mongoose.connection.readyState === 1;

  if (!databaseUp) {
    sendError(res, 503, 'SERVICE_UNAVAILABLE', 'The database is not ready.');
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

app.use('/api/v1', router);

app.use(notFoundHandler);
app.use(globalErrorHandler);

export default app;
