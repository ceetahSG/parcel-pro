import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  DATABASE_URL: z.string().trim().min(1, 'DATABASE_URL is required'),
  DATABASE_NAME: z.string().trim().min(1).default('parcel-pro'),
  TRUSTED_ORIGINS: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
    .join('\n');

  throw new Error(`Invalid environment configuration:\n${details}`);
}

const parsedOrigins = (parsed.data.TRUSTED_ORIGINS ?? '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const trustedOrigins =
  parsedOrigins.length > 0
    ? parsedOrigins
    : parsed.data.NODE_ENV === 'development'
      ? ['http://localhost:3000']
      : [];

const urlSchema = z.url();

for (const origin of trustedOrigins) {
  if (!urlSchema.safeParse(origin).success) {
    throw new Error(`TRUSTED_ORIGINS contains an invalid URL: ${origin}`);
  }
}

interface EnvConfig {
  NODE_ENV: 'development' | 'test' | 'production';
  PORT: number;
  DATABASE_URL: string;
  DATABASE_NAME: string;
  TRUSTED_ORIGINS: string[];
}

const env: EnvConfig = {
  NODE_ENV: parsed.data.NODE_ENV,
  PORT: parsed.data.PORT,
  DATABASE_URL: parsed.data.DATABASE_URL,
  DATABASE_NAME: parsed.data.DATABASE_NAME,
  TRUSTED_ORIGINS: trustedOrigins,
};

export default env;
