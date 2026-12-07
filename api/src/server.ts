import mongoose from 'mongoose';
import app from './app.js';
import connectDB from './config/db.js';
import env from './config/env.js';
import { initializeAuth } from './modules/auth/auth.config.js';
import { logger } from './utils/logger.js';

const startServer = async (): Promise<void> => {
  try {
    await connectDB();
    await initializeAuth();

    const server = app.listen(env.PORT, () => {
      logger.info('server_started', { port: env.PORT, environment: env.NODE_ENV });
    });

    const shutdown = (signal: NodeJS.Signals): void => {
      logger.info('server_shutdown', { signal });

      server.close(() => {
        void mongoose.disconnect().finally(() => process.exit(0));
      });

      // Do not let a stuck connection keep the process alive indefinitely.
      setTimeout(() => process.exit(1), 10_000).unref();
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (error) {
    logger.error('server_start_failed', {
      message: error instanceof Error ? error.message : String(error),
    });
    process.exit(1);
  }
};

void startServer();
