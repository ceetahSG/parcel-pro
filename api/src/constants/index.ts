/**
 * Stable, machine-readable error codes.
 * Source of truth: docs/api-design.md §7. Clients switch on these values,
 * so a code must never be renamed inside v1.
 */
export const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INVALID_ID: 'INVALID_ID',
  INVALID_WEIGHT: 'INVALID_WEIGHT',
  COD_AMOUNT_REQUIRED: 'COD_AMOUNT_REQUIRED',
  COD_AMOUNT_SHORT: 'COD_AMOUNT_SHORT',
  BRANCH_UNAVAILABLE: 'BRANCH_UNAVAILABLE',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  ACCOUNT_INACTIVE: 'ACCOUNT_INACTIVE',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  INVALID_STATE_TRANSITION: 'INVALID_STATE_TRANSITION',
  PRICE_CHANGED: 'PRICE_CHANGED',
  PAYMENT_ALREADY_COMPLETED: 'PAYMENT_ALREADY_COMPLETED',
  PAYMENT_AMOUNT_MISMATCH: 'PAYMENT_AMOUNT_MISMATCH',
  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
  LAST_ADMIN_PROTECTED: 'LAST_ADMIN_PROTECTED',
  RATE_LIMITED: 'RATE_LIMITED',
  CONFIGURATION_ERROR: 'CONFIGURATION_ERROR',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  GATEWAY_ERROR: 'GATEWAY_ERROR',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

/** API version segment used in every versioned path. */
export const API_VERSION = 'v1';

/** Application user roles (docs/database-design.md §5.1). */
export const USER_ROLES = {
  CUSTOMER: 'CUSTOMER',
  OPERATOR: 'OPERATOR',
  ADMIN: 'ADMIN',
} as const;

export type UserRole = (typeof USER_ROLES)[keyof typeof USER_ROLES];

/** Account lifecycle statuses enforced on every authenticated request. */
export const ACCOUNT_STATUSES = {
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED',
  DEACTIVATED: 'DEACTIVATED',
} as const;

export type AccountStatus = (typeof ACCOUNT_STATUSES)[keyof typeof ACCOUNT_STATUSES];
