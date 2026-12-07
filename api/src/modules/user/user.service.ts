import { ObjectId } from 'mongodb';
import type { Where } from 'better-auth/types';
import {
  ACCOUNT_STATUSES,
  ERROR_CODES,
  USER_ROLES,
  type AccountStatus,
  type UserRole,
} from '../../constants/index.js';
import { AppError } from '../../utils/errors.js';
import { getAuth } from '../auth/auth.config.js';
import { authService } from '../auth/auth.service.js';
import {
  parseAuthUserDoc,
  toAdminUserDto,
  toSafeUserDto,
  type AdminUserDto,
  type SafeUserDto,
} from '../auth/auth.types.js';
import { Branch } from '../branch/branch.model.js';

const ensureActiveBranch = async (branchId: string): Promise<void> => {
  const branch = await Branch.findById(branchId).lean();
  if (!branch) {
    throw new AppError(400, ERROR_CODES.BRANCH_UNAVAILABLE, 'Assigned branch does not exist.');
  }

  const branchStatus = (branch as { status?: unknown }).status;
  if (typeof branchStatus === 'string' && branchStatus !== 'ACTIVE') {
    throw new AppError(400, ERROR_CODES.BRANCH_UNAVAILABLE, 'Assigned branch is inactive.');
  }
};

const getOwnProfile = async (userId: string): Promise<SafeUserDto> => {
  const user = await authService.getFreshUserById(userId);
  if (!user) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'User not found.');
  }
  return toSafeUserDto(user);
};

const updateOwnProfile = async (
  userId: string,
  payload: { name?: string; phone?: string | null; image?: string | null },
): Promise<SafeUserDto> => {
  const updateFields: Record<string, unknown> = {};
  if (payload.name !== undefined) {
    updateFields.name = payload.name;
  }
  if (payload.phone !== undefined) {
    updateFields.phone = payload.phone;
  }
  if (payload.image !== undefined) {
    updateFields.image = payload.image;
  }

  if (Object.keys(updateFields).length > 0) {
    const auth = getAuth();
    const ctx = await auth.$context;
    await ctx.internalAdapter.updateUser(userId, updateFields);
  }

  return getOwnProfile(userId);
};

export interface ListUsersFilters {
  role?: UserRole;
  accountStatus?: AccountStatus;
  branchId?: string;
  search?: string;
  page: number;
  limit: number;
}

const listUsers = async (
  filters: ListUsersFilters,
): Promise<{
  items: AdminUserDto[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}> => {
  const auth = getAuth();
  const ctx = await auth.$context;

  const baseWhere: Where[] = [];
  if (filters.role) {
    baseWhere.push({ field: 'role', value: filters.role });
  }
  if (filters.accountStatus) {
    baseWhere.push({ field: 'accountStatus', value: filters.accountStatus });
  }
  if (filters.branchId) {
    baseWhere.push({ field: 'branchId', value: filters.branchId });
  }

  const searchTerm = filters.search?.trim().toLowerCase() || null;

  if (!searchTerm) {
    const offset = (filters.page - 1) * filters.limit;
    const [docs, total] = await Promise.all([
      ctx.adapter.findMany({
        model: 'user',
        where: baseWhere,
        limit: filters.limit,
        offset,
        sortBy: { field: 'createdAt', direction: 'desc' },
      }),
      ctx.adapter.count({ model: 'user', where: baseWhere }),
    ]);

    const items = docs
      .map((doc) => parseAuthUserDoc(doc as Record<string, unknown>))
      .filter((user): user is NonNullable<typeof user> => user !== null)
      .map(toAdminUserDto);

    return {
      items,
      meta: {
        page: filters.page,
        limit: filters.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / filters.limit)),
      },
    };
  }

  const allDocs = await ctx.adapter.findMany({
    model: 'user',
    where: baseWhere,
    limit: 500,
    sortBy: { field: 'createdAt', direction: 'desc' },
  });

  const matched = allDocs
    .map((doc) => parseAuthUserDoc(doc as Record<string, unknown>))
    .filter((user): user is NonNullable<typeof user> => user !== null)
    .filter((user) =>
      [user.name, user.email, user.phone, user.employeeId].some(
        (field) => field && field.toLowerCase().includes(searchTerm),
      ),
    );

  const total = matched.length;
  const start = (filters.page - 1) * filters.limit;
  const items = matched.slice(start, start + filters.limit).map(toAdminUserDto);

  return {
    items,
    meta: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / filters.limit)),
    },
  };
};

const getUserByIdForAdmin = async (userId: string): Promise<AdminUserDto> => {
  const user = await authService.getFreshUserById(userId);
  if (!user) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'User not found.');
  }
  return toAdminUserDto(user);
};

const createOperator = async (payload: {
  name: string;
  email: string;
  password: string;
  phone?: string | null;
  employeeId?: string | null;
  branchId: string;
}): Promise<AdminUserDto> => {
  await ensureActiveBranch(payload.branchId);

  const created = await authService.provisionUser({
    name: payload.name,
    email: payload.email,
    password: payload.password,
    role: USER_ROLES.OPERATOR,
    phone: payload.phone ?? null,
    employeeId: payload.employeeId ?? null,
    branchId: payload.branchId,
    emailVerified: true,
  });

  return toAdminUserDto(created);
};

const updateOperator = async (
  operatorId: string,
  payload: {
    branchId?: string;
    accountStatus?: AccountStatus;
    reason?: string;
  },
  actorUserId: string,
): Promise<AdminUserDto> => {
  const existing = await authService.getFreshUserById(operatorId);
  if (!existing || existing.role !== USER_ROLES.OPERATOR) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, 'Operator not found.');
  }

  if (payload.branchId !== undefined) {
    await ensureActiveBranch(payload.branchId);
    const auth = getAuth();
    const ctx = await auth.$context;
    await ctx.internalAdapter.updateUser(existing.id, { branchId: payload.branchId });
  }

  if (payload.accountStatus !== undefined) {
    await authService.updateUserAccountStatus({
      targetUserId: existing.id,
      accountStatus: payload.accountStatus,
      reason:
        payload.reason ??
        (payload.accountStatus === ACCOUNT_STATUSES.ACTIVE ? null : 'Updated by administrator'),
      actorUserId,
    });
  }

  return getUserByIdForAdmin(existing.id);
};

const createAdmin = async (payload: {
  name: string;
  email: string;
  password: string;
  phone?: string | null;
  employeeId?: string | null;
}): Promise<AdminUserDto> => {
  const created = await authService.provisionUser({
    name: payload.name,
    email: payload.email,
    password: payload.password,
    role: USER_ROLES.ADMIN,
    phone: payload.phone ?? null,
    employeeId: payload.employeeId ?? null,
    branchId: null,
    emailVerified: true,
  });

  return toAdminUserDto(created);
};

const updateUserStatus = async (
  targetUserId: string,
  payload: { accountStatus: AccountStatus; reason?: string },
  actorUserId: string,
): Promise<AdminUserDto> => {
  const updated = await authService.updateUserAccountStatus({
    targetUserId,
    accountStatus: payload.accountStatus,
    reason: payload.reason ?? null,
    actorUserId,
  });

  return toAdminUserDto(updated);
};

export const isValidObjectId = (id: string): boolean => ObjectId.isValid(id);

export const userService = {
  getOwnProfile,
  updateOwnProfile,
  listUsers,
  getUserByIdForAdmin,
  createOperator,
  updateOperator,
  createAdmin,
  updateUserStatus,
};
