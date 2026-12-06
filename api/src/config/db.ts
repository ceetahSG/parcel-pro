import mongoose from 'mongoose';
import env from './env.js';

const connectDB = async (): Promise<void> => {
  mongoose.set('strictQuery', true);

  await mongoose.connect(env.DATABASE_URL, {
    dbName: env.DATABASE_NAME,
    serverSelectionTimeoutMS: 10_000,
    // Production should create indexes through a controlled migration/deploy step.
    autoIndex: env.NODE_ENV !== 'production',
  });

  console.log(`MongoDB connected (database: ${env.DATABASE_NAME})`);
};

export default connectDB;
