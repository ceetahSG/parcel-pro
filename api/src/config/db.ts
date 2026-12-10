import mongoose from 'mongoose';
import { logger } from '../utils/logger.js';
import env from './env.js';

// Memoized connection promise: concurrent callers (e.g. a serverless cold
// start racing its first requests) share one attempt instead of racing on
// the readyState check, which is `2` (connecting) while the attempt is in
// flight (docs/vercel-deployment-audit.md C2).
let connectionPromise: Promise<void> | null = null;

// One default connection for the whole process — never open a second one.
mongoose.connection.on('disconnected', () => {
  // Allow the next caller to reconnect after an unexpected drop.
  connectionPromise = null;
  logger.warn('mongo_disconnected', { database: env.DATABASE_NAME });
});

mongoose.connection.on('error', (error: Error) => {
  logger.error('mongo_error', { message: error.message });
});

const connectDB = async (): Promise<void> => {
  mongoose.set('strictQuery', true);

  if (mongoose.connection.readyState === 1) {
    logger.info('mongo_already_connected', { database: env.DATABASE_NAME });
    return;
  }

  if (!connectionPromise) {
    connectionPromise = mongoose
      .connect(env.DATABASE_URL, {
        dbName: env.DATABASE_NAME,
        serverSelectionTimeoutMS: 10_000,
        // Serverless instances scale out, so cap each instance's pool:
        // mongoose' default of 100 connections per instance would exhaust
        // the Atlas connection budget (docs/vercel-deployment-audit.md C2;
        // recommended 5–10 per instance).
        maxPoolSize: 10,
        // Production must create indexes through a controlled deploy step.
        autoIndex: env.NODE_ENV !== 'production',
      })
      .then(() => {
        logger.info('mongo_connected', { database: env.DATABASE_NAME });
      })
      .catch((error: unknown) => {
        // Failed attempts must not be memoized — the next caller retries.
        connectionPromise = null;
        throw error;
      });
  }

  await connectionPromise;
};

export default connectDB;
