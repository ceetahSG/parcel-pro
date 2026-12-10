import { z } from 'zod';

export type NodeEnv = 'development' | 'test' | 'production';

export interface EnvConfig {
  NODE_ENV: NodeEnv;
  PORT: number;
  DATABASE_URL: string;
  DATABASE_NAME: string;
  LOG_LEVEL: 'debug' | 'info' | 'warn' | 'error';
  /** null when not configured yet (dev/test fallback only; required in production). */
  BETTER_AUTH_SECRET: string | null;
  BETTER_AUTH_URL: string | null;
  /** Public origin of the web app; drives the CORS allow-list. */
  FRONTEND_URL: string | null;
  /** Every browser origin allowed to call the API with credentials. */
  CORS_ORIGINS: string[];
  /** Optional Google OAuth credentials. Both must be set to enable Google sign-in. */
  GOOGLE_CLIENT_ID: string | null;
  GOOGLE_CLIENT_SECRET: string | null;
  GOOGLE_OAUTH_ENABLED: boolean;
  SSLCOMMERZ_MODE: 'sandbox' | 'production';
  SSLCOMMERZ_STORE_ID: string | null;
  SSLCOMMERZ_STORE_PASSWORD: string | null;
  API_PUBLIC_URL: string | null;
  /**
   * Bare parent domain (e.g. `example.com`) shared by the web and API
   * subdomains so Better Auth can issue the session cookie with a
   * `Domain=` attribute (cross-subdomain sharing). Required in production
   * when BETTER_AUTH_URL and FRONTEND_URL are different origins.
   */
  AUTH_COOKIE_DOMAIN: string | null;
}

const rawSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  DATABASE_URL: z.string().trim().min(1, 'DATABASE_URL is required'),
  DATABASE_NAME: z.string().trim().min(1).default('parcel-pro'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  BETTER_AUTH_SECRET: z.string().optional(),
  BETTER_AUTH_URL: z.string().optional(),
  FRONTEND_URL: z.string().optional(),
  TRUSTED_ORIGINS: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  SSLCOMMERZ_MODE: z.enum(['sandbox', 'production']).default('sandbox'),
  SSLCOMMERZ_STORE_ID: z.string().optional(),
  SSLCOMMERZ_STORE_PASSWORD: z.string().optional(),
  API_PUBLIC_URL: z.string().optional(),
  AUTH_COOKIE_DOMAIN: z.string().optional(),
});

type RawEnv = z.infer<typeof rawSchema>;

const PRODUCTION_REQUIRED: Array<{ key: keyof RawEnv; label: string }> = [
  { key: 'BETTER_AUTH_SECRET', label: 'BETTER_AUTH_SECRET' },
  { key: 'BETTER_AUTH_URL', label: 'BETTER_AUTH_URL' },
  { key: 'FRONTEND_URL', label: 'FRONTEND_URL' },
];

const asValue = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};

const isUrl = (value: string): boolean => z.url().safeParse(value).success;

const stripTrailingSlash = (value: string): string => value.replace(/\/+$/, '');

const formatIssues = (issues: string[]): string =>
  `Invalid environment configuration:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`;

/**
 * Pure environment parser: takes a process-env style object and returns a
 * validated, normalised config. No dotenv, no process access — so it can be
 * unit-tested without touching the real environment.
 */
export const parseEnv = (source: NodeJS.ProcessEnv): EnvConfig => {
  const parsed = rawSchema.safeParse(source);

  if (!parsed.success) {
    throw new Error(
      formatIssues(
        parsed.error.issues.map(
          (issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`,
        ),
      ),
    );
  }

  const data = parsed.data;
  const issues: string[] = [];

  const secret = asValue(data.BETTER_AUTH_SECRET);
  const authUrl = asValue(data.BETTER_AUTH_URL);
  const frontendUrl = asValue(data.FRONTEND_URL);
  const googleClientId = asValue(data.GOOGLE_CLIENT_ID);
  const googleClientSecret = asValue(data.GOOGLE_CLIENT_SECRET);
  const sslCommerzStoreId = asValue(data.SSLCOMMERZ_STORE_ID);
  const sslCommerzStorePassword = asValue(data.SSLCOMMERZ_STORE_PASSWORD);
  const apiPublicUrl = asValue(data.API_PUBLIC_URL);
  const authCookieDomain = asValue(data.AUTH_COOKIE_DOMAIN);

  if (data.NODE_ENV === 'production') {
    for (const { key, label } of PRODUCTION_REQUIRED) {
      if (!asValue(String(data[key] ?? ''))) {
        issues.push(`${label}: required when NODE_ENV=production`);
      }
    }
  }

  // Better Auth refuses secrets shorter than 32 characters.
  if (secret && secret.length < 32) {
    issues.push('BETTER_AUTH_SECRET: must be at least 32 characters');
  }

  if (authUrl && !isUrl(authUrl)) {
    issues.push(`BETTER_AUTH_URL: "${authUrl}" is not a valid URL`);
  }

  if (frontendUrl && !isUrl(frontendUrl)) {
    issues.push(`FRONTEND_URL: "${frontendUrl}" is not a valid URL`);
  }

  if ((googleClientId && !googleClientSecret) || (!googleClientId && googleClientSecret)) {
    issues.push('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must both be set when configuring Google OAuth');
  }

  if (
    (sslCommerzStoreId && !sslCommerzStorePassword) ||
    (!sslCommerzStoreId && sslCommerzStorePassword)
  ) {
    issues.push(
      'SSLCOMMERZ_STORE_ID and SSLCOMMERZ_STORE_PASSWORD must both be set when configuring SSLCommerz',
    );
  }

  if (apiPublicUrl && !isUrl(apiPublicUrl)) {
    issues.push(`API_PUBLIC_URL: "${apiPublicUrl}" is not a valid URL`);
  }

  if (sslCommerzStoreId && !apiPublicUrl) {
    issues.push('API_PUBLIC_URL is required when configuring SSLCommerz callbacks');
  }

  if (data.SSLCOMMERZ_MODE === 'production' && !sslCommerzStoreId) {
    issues.push('SSLCOMMERZ_STORE_ID and SSLCOMMERZ_STORE_PASSWORD are required in production mode');
  }

  if (
    authCookieDomain &&
    (/^https?:\/\//i.test(authCookieDomain) ||
      authCookieDomain.includes('/') ||
      /\s/.test(authCookieDomain))
  ) {
    issues.push(
      'AUTH_COOKIE_DOMAIN: must be a bare domain like example.com (no scheme, path or spaces)',
    );
  }

  // Split-origin deployment (two Vercel projects, docs/vercel-deployment-audit.md
  // C3): the session cookie must carry Domain=<parent domain> so both the web
  // and API subdomains receive it. Without it, server-side session checks on
  // the web origin never see the cookie and every guarded page would treat a
  // signed-in user as anonymous — fail closed instead.
  if (
    data.NODE_ENV === 'production' &&
    authUrl &&
    frontendUrl &&
    isUrl(authUrl) &&
    isUrl(frontendUrl) &&
    new URL(authUrl).origin !== new URL(frontendUrl).origin &&
    !authCookieDomain
  ) {
    issues.push(
      'AUTH_COOKIE_DOMAIN: required when BETTER_AUTH_URL and FRONTEND_URL are different origins (split-origin deployment)',
    );
  }

  const extraOrigins = (data.TRUSTED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
    .map(stripTrailingSlash);

  for (const origin of extraOrigins) {
    if (!isUrl(origin)) {
      issues.push(`TRUSTED_ORIGINS: "${origin}" is not a valid URL`);
    }
  }

  if (issues.length > 0) {
    throw new Error(formatIssues(issues));
  }

  const corsOrigins = [
    ...new Set(
      [frontendUrl && stripTrailingSlash(frontendUrl), ...extraOrigins].filter(
        (origin): origin is string => Boolean(origin),
      ),
    ),
  ];

  // The Next.js dev server runs on 3000 unless told otherwise.
  if (data.NODE_ENV === 'development' && corsOrigins.length === 0) {
    corsOrigins.push('http://localhost:3000');
  }

  return {
    NODE_ENV: data.NODE_ENV,
    PORT: data.PORT,
    DATABASE_URL: data.DATABASE_URL,
    DATABASE_NAME: data.DATABASE_NAME,
    LOG_LEVEL: data.LOG_LEVEL,
    BETTER_AUTH_SECRET: secret ?? null,
    BETTER_AUTH_URL: authUrl ? stripTrailingSlash(authUrl) : null,
    FRONTEND_URL: frontendUrl ? stripTrailingSlash(frontendUrl) : null,
    CORS_ORIGINS: corsOrigins,
    GOOGLE_CLIENT_ID: googleClientId ?? null,
    GOOGLE_CLIENT_SECRET: googleClientSecret ?? null,
    GOOGLE_OAUTH_ENABLED: Boolean(googleClientId && googleClientSecret),
    SSLCOMMERZ_MODE: data.SSLCOMMERZ_MODE,
    SSLCOMMERZ_STORE_ID: sslCommerzStoreId ?? null,
    SSLCOMMERZ_STORE_PASSWORD: sslCommerzStorePassword ?? null,
    API_PUBLIC_URL: apiPublicUrl ? stripTrailingSlash(apiPublicUrl) : null,
    AUTH_COOKIE_DOMAIN: authCookieDomain ?? null,
  };
};
