import mongoose from 'mongoose';
import { logger } from '../utils/logger.js';
import env from './env.js';

// One default connection for the whole process — never open a second one.
mongoose.connection.on('disconnected', () => {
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

  await mongoose.connect(env.DATABASE_URL, {
    dbName: env.DATABASE_NAME,
    serverSelectionTimeoutMS: 10_000,
    // Production must create indexes through a controlled deploy step.
    autoIndex: env.NODE_ENV !== 'production',
  });

  logger.info('mongo_connected', { database: env.DATABASE_NAME });
};

export default connectDB;
