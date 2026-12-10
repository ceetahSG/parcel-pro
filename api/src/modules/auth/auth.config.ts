import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import mongoose from 'mongoose';
import type { Db, MongoClient } from 'mongodb';
import env from '../../config/env.js';
import { ACCOUNT_STATUSES, ERROR_CODES, USER_ROLES } from '../../constants/index.js';
import { AppError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import {
  hasMongoOperatorKeys,
  normalizeBdPhone,
  optionalBdPhoneSchema,
} from '../../utils/validation.js';
import { isValidAccountStatus, isValidUserRole } from './auth.types.js';

export const AUTH_COOKIE_PREFIX = 'parcelpro';
export const AUTH_SESSION_COOKIE_NAMES = [
  `${AUTH_COOKIE_PREFIX}.session_token`,
  `__Secure-${AUTH_COOKIE_PREFIX}.session_token`,
] as const;

const DEFAULT_SESSION_EXPIRES_IN_SECONDS = 60 * 60 * 24 * 7; // 7 days
const DEFAULT_SESSION_UPDATE_AGE_SECONDS = 60 * 60 * 24; // 1 day
const DEFAULT_SESSION_FRESH_AGE_SECONDS = 60 * 60 * 24; // 1 day

const PRIVILEGED_INPUT_FIELDS = [
  'role',
  'accountStatus',
  'branchId',
  'employeeId',
  'statusReason',
  'statusChangedAt',
  'statusChangedByUserId',
  'lastLoginAt',
  'emailVerified',
] as const;

export interface CreateAuthOptions {
  useTransactions?: boolean;
  sessionExpiresIn?: number;
  baseURL?: string;
  trustedOrigins?: string[];
  databaseOverride?: BetterAuthOptions['database'];
  googleOAuth?: {
    clientId: string;
    clientSecret: string;
  } | null;
}

const resolveGoogleProvider = (
  override?: CreateAuthOptions['googleOAuth'],
): { google?: { clientId: string; clientSecret: string } } => {
  if (override === null) {
    return {};
  }
  if (override) {
    return { google: override };
  }
  if (env.GOOGLE_OAUTH_ENABLED && env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    return {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
      },
    };
  }
  return {};
};

export const createAuthInstance = (
  db: Db | null,
  client?: MongoClient,
  options: CreateAuthOptions = {},
) => {
  const baseURL =
    options.baseURL ?? env.BETTER_AUTH_URL ?? env.FRONTEND_URL ?? 'http://localhost:3000';

  const trustedOrigins = [
    ...new Set(
      [
        baseURL,
        env.BETTER_AUTH_URL,
        env.FRONTEND_URL,
        ...env.CORS_ORIGINS,
        ...(options.trustedOrigins ?? []),
      ].filter((origin): origin is string => Boolean(origin)),
    ),
  ];

  const isProduction = env.NODE_ENV === 'production';

  const database =
    options.databaseOverride ??
    (db
      ? mongodbAdapter(db, {
          client,
          usePlural: true,
          transaction: options.useTransactions ?? Boolean(client),
        })
      : undefined);

  let resolvedInstance: { $context: Promise<{ internalAdapter: { findUserById: (id: string) => Promise<unknown>; updateUser: (id: string, data: Record<string, unknown>) => Promise<unknown> } }> } | null = null;

  const findUserRecordById = async (userId: string): Promise<Record<string, unknown> | null> => {
    if (!resolvedInstance) return null;
    const ctx = await resolvedInstance.$context;
    const user = await ctx.internalAdapter.findUserById(userId);
    return (user as Record<string, unknown> | null) ?? null;
  };

  const createdAuth = betterAuth({
    appName: 'ParcelPro',
    baseURL,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET ?? undefined,
    database,
    trustedOrigins,
    emailAndPassword: {
      enabled: true,
      disableSignUp: false,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      autoSignIn: true,
      revokeSessionsOnPasswordReset: true,
    },
    socialProviders: resolveGoogleProvider(options.googleOAuth),
    session: {
      expiresIn: options.sessionExpiresIn ?? DEFAULT_SESSION_EXPIRES_IN_SECONDS,
      updateAge: DEFAULT_SESSION_UPDATE_AGE_SECONDS,
      freshAge: DEFAULT_SESSION_FRESH_AGE_SECONDS,
      // Disabled per security-plan §4.3 so suspension, role and branch updates
      // take effect immediately on the very next request.
      cookieCache: {
        enabled: false,
      },
    },
    user: {
      changeEmail: {
        enabled: false,
      },
      deleteUser: {
        enabled: false,
      },
      additionalFields: {
        role: {
          type: 'string',
          required: false,
          defaultValue: USER_ROLES.CUSTOMER,
          input: false,
          index: true,
        },
        phone: {
          type: 'string',
          required: false,
          defaultValue: null,
          input: true,
          validator: {
            input: optionalBdPhoneSchema,
          },
          transform: {
            input: (value) => {
              if (value === null || value === undefined || value === '') {
                return null;
              }
              return typeof value === 'string' ? normalizeBdPhone(value) : null;
            },
          },
        },
        employeeId: {
          type: 'string',
          required: false,
          defaultValue: null,
          unique: true,
          input: false,
        },
        branchId: {
          type: 'string',
          required: false,
          defaultValue: null,
          input: false,
          index: true,
        },
        accountStatus: {
          type: 'string',
          required: false,
          defaultValue: ACCOUNT_STATUSES.ACTIVE,
          input: false,
          index: true,
        },
        statusReason: {
          type: 'string',
          required: false,
          defaultValue: null,
          input: false,
          returned: false,
        },
        statusChangedAt: {
          type: 'date',
          required: false,
          defaultValue: null,
          input: false,
          returned: false,
        },
        statusChangedByUserId: {
          type: 'string',
          required: false,
          defaultValue: null,
          input: false,
          returned: false,
        },
        lastLoginAt: {
          type: 'date',
          required: false,
          defaultValue: null,
          input: false,
        },
      },
    },
    account: {
      accountLinking: {
        enabled: true,
        requireLocalEmailVerified: true,
      },
    },
    rateLimit: {
      enabled: isProduction,
      window: 60,
      max: 100,
    },
    advanced: {
      cookiePrefix: AUTH_COOKIE_PREFIX,
      useSecureCookies: isProduction,
      // Split-origin deployment: share the session cookie between the web
      // and API subdomains via Domain=<parent> (AUTH_COOKIE_DOMAIN), so
      // server components on the web origin receive the same __Secure-
      // prefixed, SameSite=Lax cookie the API issues (Stage 17B / C3).
      ...(env.AUTH_COOKIE_DOMAIN
        ? {
            crossSubDomainCookies: {
              enabled: true,
              domain: env.AUTH_COOKIE_DOMAIN,
            },
          }
        : {}),
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: isProduction,
      },
      trustedProxyHeaders: true,
      database: {
        // Better Auth's default id generator emits 32-char alphanumeric ids,
        // which the API's ObjectId param validation (userIdParamSchema)
        // rejects. The MongoDB adapter already yields ObjectId hex ids in
        // production; pinning that strategy globally keeps every adapter —
        // including the in-memory test adapter — aligned with the production
        // id format.
        generateId: () => new mongoose.Types.ObjectId().toString(),
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.body && hasMongoOperatorKeys(ctx.body)) {
          throw new APIError('BAD_REQUEST', {
            message: 'Invalid request payload.',
          });
        }

        if (ctx.path === '/sign-up/email' || ctx.path === '/update-user') {
          const body = ctx.body as Record<string, unknown> | undefined;
          if (body && typeof body === 'object') {
            for (const field of PRIVILEGED_INPUT_FIELDS) {
              if (field in body && body[field] !== undefined) {
                logger.warn('privileged_field_rejected', {
                  path: ctx.path,
                  field,
                });
                throw new APIError('FORBIDDEN', {
                  code: 'FORBIDDEN_PRIVILEGED_FIELD',
                  message:
                    'Staff registration and privileged account fields are not allowed on public endpoints.',
                });
              }
            }
          }
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, context) => {
            const raw = user as Record<string, unknown>;
            const normalizedEmail =
              typeof raw.email === 'string' ? raw.email.trim().toLowerCase() : raw.email;

            let normalizedPhone: string | null = null;
            if (typeof raw.phone === 'string' && raw.phone.trim() !== '') {
              try {
                normalizedPhone = normalizeBdPhone(raw.phone);
              } catch (error) {
                throw new APIError('BAD_REQUEST', {
                  message: error instanceof Error ? error.message : 'Invalid phone number.',
                });
              }
            }

            // Public HTTP flows (email signup or Google OAuth) ALWAYS create
            // an active CUSTOMER with no branch or employee assignment.
            // `context` is the Better Auth endpoint context from AsyncLocalStorage:
            // it is an object only while a Better Auth endpoint (sign-up, OAuth
            // callback) is executing and `undefined` for internal provisioning
            // (admin routes, seed script), so test truthiness — `undefined !== null`
            // would misclassify every internal call as a public signup and demote
            // the role to CUSTOMER.
            if (context) {
              return {
                data: {
                  ...user,
                  email: normalizedEmail as string,
                  phone: normalizedPhone,
                  role: USER_ROLES.CUSTOMER,
                  accountStatus: ACCOUNT_STATUSES.ACTIVE,
                  branchId: null,
                  employeeId: null,
                  statusReason: null,
                  statusChangedAt: null,
                  statusChangedByUserId: null,
                },
              };
            }

            // Internal provisioning (Admin operator/admin creation or seed):
            const role = isValidUserRole(raw.role) ? raw.role : USER_ROLES.CUSTOMER;
            const accountStatus = isValidAccountStatus(raw.accountStatus)
              ? raw.accountStatus
              : ACCOUNT_STATUSES.ACTIVE;
            const branchId =
              typeof raw.branchId === 'string' && raw.branchId.trim() !== ''
                ? raw.branchId.trim()
                : null;
            const employeeId =
              typeof raw.employeeId === 'string' && raw.employeeId.trim() !== ''
                ? raw.employeeId.trim().toUpperCase()
                : null;

            if (role === USER_ROLES.OPERATOR && !branchId) {
              throw new APIError('BAD_REQUEST', {
                message: 'Operator accounts must be assigned to an active branch.',
              });
            }
            if (role !== USER_ROLES.OPERATOR && branchId) {
              throw new APIError('BAD_REQUEST', {
                message: 'Only operator accounts can be assigned to a branch.',
              });
            }

            return {
              data: {
                ...user,
                email: normalizedEmail as string,
                phone: normalizedPhone,
                role,
                accountStatus,
                branchId,
                employeeId,
              },
            };
          },
        },
        update: {
          before: async (user, context) => {
            const raw = user as Record<string, unknown>;
            const sanitized: Record<string, unknown> = { ...raw };

            if ('phone' in sanitized) {
              if (
                sanitized.phone === null ||
                sanitized.phone === undefined ||
                sanitized.phone === ''
              ) {
                sanitized.phone = null;
              } else if (typeof sanitized.phone === 'string') {
                try {
                  sanitized.phone = normalizeBdPhone(sanitized.phone);
                } catch (error) {
                  throw new APIError('BAD_REQUEST', {
                    message: error instanceof Error ? error.message : 'Invalid phone number.',
                  });
                }
              }
            }

            // Block any privileged field mutation from HTTP user-update flows
            // (Better Auth endpoint context present; `undefined` for internal
            // admin/service updates).
            if (context) {
              for (const field of PRIVILEGED_INPUT_FIELDS) {
                delete sanitized[field];
              }
            }

            return { data: sanitized };
          },
        },
      },
      account: {
        create: {
          before: async (account, context) => {
            if (account.providerId !== 'credential') {
              const userDoc = context?.context
                ? ((await context.context.internalAdapter.findUserById(
                    String(account.userId),
                  )) as unknown as Record<string, unknown> | null)
                : await findUserRecordById(String(account.userId));

              if (userDoc) {
                if (userDoc.role !== USER_ROLES.CUSTOMER) {
                  throw new APIError('FORBIDDEN', {
                    code: 'STAFF_OAUTH_DISABLED',
                    message: 'Staff accounts must sign in with email and password.',
                  });
                }
                if (userDoc.accountStatus !== ACCOUNT_STATUSES.ACTIVE) {
                  throw new APIError('FORBIDDEN', {
                    code: ERROR_CODES.ACCOUNT_INACTIVE,
                    message: 'Your account is suspended or deactivated.',
                  });
                }
              }
            }
          },
        },
      },
      session: {
        create: {
          before: async (session, context) => {
            const userDoc = context?.context
              ? ((await context.context.internalAdapter.findUserById(
                  String(session.userId),
                )) as unknown as Record<string, unknown> | null)
              : await findUserRecordById(String(session.userId));

            if (!userDoc || userDoc.accountStatus !== ACCOUNT_STATUSES.ACTIVE) {
              throw new APIError('FORBIDDEN', {
                code: ERROR_CODES.ACCOUNT_INACTIVE,
                message: 'Your account is suspended or deactivated.',
              });
            }

            // Staff accounts are prohibited from OAuth login (open-questions Q-15).
            if (
              context?.path?.startsWith('/callback') &&
              userDoc.role !== USER_ROLES.CUSTOMER
            ) {
              throw new APIError('FORBIDDEN', {
                code: 'STAFF_OAUTH_DISABLED',
                message: 'Staff accounts must sign in with email and password.',
              });
            }
          },
          after: async (session, context) => {
            try {
              if (context?.context) {
                await context.context.internalAdapter.updateUser(String(session.userId), {
                  lastLoginAt: new Date(),
                });
              } else if (resolvedInstance) {
                const ctx = await resolvedInstance.$context;
                await ctx.internalAdapter.updateUser(String(session.userId), {
                  lastLoginAt: new Date(),
                });
              }
            } catch (error) {
              logger.warn('last_login_update_failed', {
                message: error instanceof Error ? error.message : String(error),
              });
            }
          },
        },
      },
    },
  });

  resolvedInstance = createdAuth as unknown as typeof resolvedInstance;
  return createdAuth;
};

export type BetterAuthInstance = ReturnType<typeof createAuthInstance>;

let authInstance: BetterAuthInstance | null = null;
let indexesEnsured = false;

export const ensureAuthIndexes = async (db: Db): Promise<void> => {
  if (indexesEnsured) {
    return;
  }

  const users = db.collection('users');
  await Promise.all([
    users.createIndex({ role: 1, accountStatus: 1 }, { background: true }),
    users.createIndex({ branchId: 1, accountStatus: 1 }, { background: true }),
    users.createIndex({ createdAt: -1 }, { background: true }),
  ]);

  indexesEnsured = true;
};

/**
 * Checks whether the connected MongoDB topology supports multi-document
 * transactions (replica set or mongos). Standalone servers must disable
 * adapter transactions so Better Auth writes do not fail.
 */
const supportsMongoTransactions = async (client: MongoClient): Promise<boolean> => {
  try {
    const hello = await client.db('admin').command({ hello: 1 });
    return Boolean(hello.setName || hello.msg === 'isdbgrid');
  } catch {
    return false;
  }
};

export const initializeAuth = async (): Promise<BetterAuthInstance> => {
  if (authInstance) {
    return authInstance;
  }

  if (mongoose.connection.readyState !== 1) {
    throw new AppError(503, ERROR_CODES.SERVICE_UNAVAILABLE, 'The database is not ready.');
  }

  const client = mongoose.connection.getClient() as unknown as MongoClient;
  const db = client.db(env.DATABASE_NAME);
  const useTransactions = await supportsMongoTransactions(client);

  await ensureAuthIndexes(db);
  authInstance = createAuthInstance(db, client, { useTransactions });

  return authInstance;
};

export const getAuth = (): BetterAuthInstance => {
  if (authInstance) {
    return authInstance;
  }

  if (mongoose.connection.readyState !== 1) {
    throw new AppError(503, ERROR_CODES.SERVICE_UNAVAILABLE, 'The database is not ready.');
  }

  const client = mongoose.connection.getClient() as unknown as MongoClient;
  const db = client.db(env.DATABASE_NAME);
  authInstance = createAuthInstance(db, client, { useTransactions: true });
  return authInstance;
};

export const getUsersCollection = () => {
  if (mongoose.connection.readyState !== 1) {
    throw new AppError(503, ERROR_CODES.SERVICE_UNAVAILABLE, 'The database is not ready.');
  }
  const client = mongoose.connection.getClient() as unknown as MongoClient;
  return client.db(env.DATABASE_NAME).collection('users');
};

/** Test-only helper to inject an isolated auth instance. */
export const setAuthForTesting = (instance: BetterAuthInstance | null): void => {
  authInstance = instance;
  indexesEnsured = false;
};
