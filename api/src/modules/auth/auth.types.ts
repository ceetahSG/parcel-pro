import { ObjectId, type Document, type Filter } from 'mongodb';
import {
  ACCOUNT_STATUSES,
  USER_ROLES,
  type AccountStatus,
  type UserRole,
} from '../../constants/index.js';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  role: UserRole;
  phone: string | null;
  employeeId: string | null;
  branchId: string | null;
  accountStatus: AccountStatus;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthUserWithAudit extends AuthUser {
  statusReason: string | null;
  statusChangedAt: Date | null;
  statusChangedByUserId: string | null;
}

export interface AuthSession {
  id: string;
  token: string;
  userId: string;
  expiresAt: Date;
}

export interface SafeUserDto {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  role: UserRole;
  phone: string | null;
  employeeId: string | null;
  branchId: string | null;
  accountStatus: AccountStatus;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminUserDto extends SafeUserDto {
  statusReason: string | null;
  statusChangedAt: string | null;
  statusChangedByUserId: string | null;
}

const VALID_ROLES = new Set<string>(Object.values(USER_ROLES));
const VALID_STATUSES = new Set<string>(Object.values(ACCOUNT_STATUSES));

export const isValidUserRole = (value: unknown): value is UserRole =>
  typeof value === 'string' && VALID_ROLES.has(value);

export const isValidAccountStatus = (value: unknown): value is AccountStatus =>
  typeof value === 'string' && VALID_STATUSES.has(value);

const toNullableString = (value: unknown): string | null => {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  return String(value);
};

const toDateOrNull = (value: unknown): Date | null => {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

/**
 * Parses a raw MongoDB user document into a strict AuthUserWithAudit.
 * Fails closed (returns null) if required invariants like role or accountStatus
 * are missing or invalid.
 */
export const parseAuthUserDoc = (doc: Record<string, unknown> | null): AuthUserWithAudit | null => {
  if (!doc) return null;

  const rawId = doc.id ?? doc._id;
  if (!rawId) return null;

  if (!isValidUserRole(doc.role) || !isValidAccountStatus(doc.accountStatus)) {
    return null;
  }

  return {
    id: String(rawId),
    name: typeof doc.name === 'string' ? doc.name : '',
    email: typeof doc.email === 'string' ? doc.email : '',
    emailVerified: Boolean(doc.emailVerified),
    image: toNullableString(doc.image),
    role: doc.role,
    phone: toNullableString(doc.phone),
    employeeId: toNullableString(doc.employeeId),
    branchId: toNullableString(doc.branchId),
    accountStatus: doc.accountStatus,
    lastLoginAt: toDateOrNull(doc.lastLoginAt),
    createdAt: toDateOrNull(doc.createdAt) ?? new Date(0),
    updatedAt: toDateOrNull(doc.updatedAt) ?? new Date(0),
    statusReason: toNullableString(doc.statusReason),
    statusChangedAt: toDateOrNull(doc.statusChangedAt),
    statusChangedByUserId: toNullableString(doc.statusChangedByUserId),
  };
};

export const toSafeUserDto = (user: AuthUser): SafeUserDto => ({
  id: user.id,
  name: user.name,
  email: user.email,
  emailVerified: user.emailVerified,
  image: user.image,
  role: user.role,
  phone: user.phone,
  employeeId: user.employeeId,
  branchId: user.branchId,
  accountStatus: user.accountStatus,
  lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
  createdAt: user.createdAt.toISOString(),
  updatedAt: user.updatedAt.toISOString(),
});

export const toAdminUserDto = (user: AuthUserWithAudit): AdminUserDto => ({
  ...toSafeUserDto(user),
  statusReason: user.statusReason,
  statusChangedAt: user.statusChangedAt ? user.statusChangedAt.toISOString() : null,
  statusChangedByUserId: user.statusChangedByUserId,
});

export const toUserIdFilter = (userId: string): Filter<Document> => {
  if (ObjectId.isValid(userId)) {
    return { _id: new ObjectId(userId) };
  }
  return { _id: userId as unknown as ObjectId };
};
