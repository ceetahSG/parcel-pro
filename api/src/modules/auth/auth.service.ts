import env from '../../config/env.js';
import {
  ACCOUNT_STATUSES,
  ERROR_CODES,
  USER_ROLES,
  type AccountStatus,
  type UserRole,
} from '../../constants/index.js';
import { AppError } from '../../utils/errors.js';
import { normalizeBdPhone } from '../../utils/validation.js';
import { getAuth } from './auth.config.js';
import { parseAuthUserDoc, type AuthUserWithAudit } from './auth.types.js';

export interface ProvisionUserInput {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  phone?: string | null;
  employeeId?: string | null;
  branchId?: string | null;
  emailVerified?: boolean;
}

const getFreshUserById = async (userId: string): Promise<AuthUserWithAudit | null> => {
  const auth = getAuth();
  const ctx = await auth.$context;
  const doc = await ctx.internalAdapter.findUserById(userId);
  return parseAuthUserDoc(doc as unknown as Record<string, unknown> | null);
};

const revokeUserSessions = async (userId: string): Promise<void> => {
  const auth = getAuth();
  const ctx = await auth.$context;
  await ctx.internalAdapter.deleteUserSessions(userId);
};

/**
 * Provisions a user through Better Auth's internal adapter + password hasher so
 * credentials live in Better Auth's `users` and `accounts` collections with no
 * duplicate user model.
 */
const provisionUser = async (input: ProvisionUserInput): Promise<AuthUserWithAudit> => {
  const auth = getAuth();
  const ctx = await auth.$context;

  const email = input.email.trim().toLowerCase();
  const existingEmail = await ctx.internalAdapter.findUserByEmail(email);
  if (existingEmail?.user) {
    throw new AppError(409, ERROR_CODES.CONFLICT, 'An account with this email already exists.', [
      { field: 'email', message: 'Email is already registered.' },
    ]);
  }

  const normalizedEmployeeId = input.employeeId ? input.employeeId.trim().toUpperCase() : null;
  if (normalizedEmployeeId) {
    const existingEmployee = await ctx.adapter.findOne({
      model: 'user',
      where: [{ field: 'employeeId', value: normalizedEmployeeId }],
    });
    if (existingEmployee) {
      throw new AppError(
        409,
        ERROR_CODES.CONFLICT,
        'An account with this employee ID already exists.',
        [{ field: 'employeeId', message: 'Employee ID is already in use.' }],
      );
    }
  }

  const normalizedPhone =
    input.phone && input.phone.trim() !== '' ? normalizeBdPhone(input.phone) : null;

  if (input.role === USER_ROLES.OPERATOR && !input.branchId) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      'Operator accounts must be assigned to an active branch.',
      [{ field: 'branchId', message: 'Branch ID is required for operators.' }],
    );
  }

  if (input.role !== USER_ROLES.OPERATOR && input.branchId) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      'Only operator accounts can be assigned to a branch.',
      [{ field: 'branchId', message: 'Branch ID is only valid for operators.' }],
    );
  }

  const passwordHash = await ctx.password.hash(input.password);

  const createdUser = await ctx.internalAdapter.createUser(
    {
      name: input.name.trim(),
      email,
      emailVerified: input.emailVerified ?? input.role !== USER_ROLES.CUSTOMER,
      image: null,
      role: input.role,
      phone: normalizedPhone,
      employeeId: normalizedEmployeeId,
      branchId: input.role === USER_ROLES.OPERATOR ? input.branchId! : null,
      accountStatus: ACCOUNT_STATUSES.ACTIVE,
      statusReason: null,
      statusChangedAt: null,
      statusChangedByUserId: null,
      lastLoginAt: null,
    },
    { method: 'admin' },
  );

  await ctx.internalAdapter.createAccount({
    userId: createdUser.id,
    accountId: createdUser.id,
    providerId: 'credential',
    password: passwordHash,
  });

  const fresh = await getFreshUserById(createdUser.id);
  if (!fresh) {
    throw new AppError(500, ERROR_CODES.INTERNAL_ERROR, 'Failed to read provisioned user.');
  }

  return fresh;
};

export interface UpdateAccountStatusInput {
  targetUserId: string;
  accountStatus: AccountStatus;
  reason?: string | null;
  actorUserId: string;
}

const updateUserAccountStatus = async ({
  targetUserId,
  accountStatus,
  reason,
  actorUserId,
}: UpdateAccountStatusInput): Promise<AuthUserWithAudit> => {
  const targetUser = await getFreshUserById(targetUserId);
  if (!targetUser) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'User not found.');
  }

  if (accountStatus !== ACCOUNT_STATUSES.ACTIVE) {
    if (targetUser.id === actorUserId) {
      throw new AppError(
        409,
        ERROR_CODES.LAST_ADMIN_PROTECTED,
        'You cannot suspend or deactivate your own account.',
      );
    }

    if (
      targetUser.role === USER_ROLES.ADMIN &&
      targetUser.accountStatus === ACCOUNT_STATUSES.ACTIVE
    ) {
      const auth = getAuth();
      const ctx = await auth.$context;
      const activeAdminCount = await ctx.adapter.count({
        model: 'user',
        where: [
          { field: 'role', value: USER_ROLES.ADMIN },
          { field: 'accountStatus', value: ACCOUNT_STATUSES.ACTIVE },
        ],
      });

      if (activeAdminCount <= 1) {
        throw new AppError(
          409,
          ERROR_CODES.LAST_ADMIN_PROTECTED,
          'Cannot suspend or deactivate the last active admin account.',
        );
      }
    }
  }

  const trimmedReason = reason?.trim() || null;
  if (accountStatus !== ACCOUNT_STATUSES.ACTIVE && !trimmedReason) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      'A reason is required when suspending or deactivating an account.',
      [{ field: 'reason', message: 'Reason is required.' }],
    );
  }

  const auth = getAuth();
  const ctx = await auth.$context;

  await ctx.internalAdapter.updateUser(targetUser.id, {
    accountStatus,
    statusReason: accountStatus === ACCOUNT_STATUSES.ACTIVE ? null : trimmedReason,
    statusChangedAt: new Date(),
    statusChangedByUserId: actorUserId,
  });

  if (accountStatus !== ACCOUNT_STATUSES.ACTIVE) {
    await revokeUserSessions(targetUser.id);
  }

  const updated = await getFreshUserById(targetUser.id);
  if (!updated) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'User not found after update.');
  }

  return updated;
};

const getPublicAuthConfig = () => ({
  googleEnabled: env.GOOGLE_OAUTH_ENABLED,
});

export const authService = {
  getFreshUserById,
  revokeUserSessions,
  provisionUser,
  updateUserAccountStatus,
  getPublicAuthConfig,
};
