import mongoose from 'mongoose';
import app from './app.js';
import connectDB from './config/db.js';
import env from './config/env.js';

const startServer = async (): Promise<void> => {
  try {
    await connectDB();

    const server = app.listen(env.PORT, () => {
      console.log(`ParcelPro API listening on port ${env.PORT} (${env.NODE_ENV})`);
    });

    const shutdown = (signal: NodeJS.Signals): void => {
      console.log(`${signal} received; shutting down`);

      server.close(() => {
        void mongoose.disconnect().finally(() => process.exit(0));
      });

      // Do not let a stuck connection keep the process alive indefinitely.
      setTimeout(() => process.exit(1), 10_000).unref();
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Application startup failed:', message);
    process.exit(1);
  }
};

void startServer();
