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
  INVALID_AMOUNT: 'INVALID_AMOUNT',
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

/**
 * Branch status (docs/database-design.md §5.2). Only ACTIVE branches are
 * selectable for quotes, bookings and operator assignment; deactivation is
 * soft and references remain valid.
 */
export const BRANCH_STATUSES = {
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
} as const;

export type BranchStatus = (typeof BRANCH_STATUSES)[keyof typeof BRANCH_STATUSES];

/** Single supported currency; all money fields are integer poisha. */
export const DEFAULT_CURRENCY = 'BDT';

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

/**
 * Parcel lifecycle statuses (docs/database-design.md §5.3, state machine §6).
 * The state machine module — not these constants — decides legal transitions.
 */
export const PARCEL_STATUSES = {
  BOOKED: 'BOOKED',
  RECEIVED_AT_ORIGIN: 'RECEIVED_AT_ORIGIN',
  IN_TRANSIT: 'IN_TRANSIT',
  RECEIVED_AT_DESTINATION: 'RECEIVED_AT_DESTINATION',
  OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
  DELIVERY_FAILED: 'DELIVERY_FAILED',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
} as const;

export type ParcelStatus = (typeof PARCEL_STATUSES)[keyof typeof PARCEL_STATUSES];

/** Parcel-level payment summary status (docs/database-design.md §5.3). */
export const PARCEL_PAYMENT_STATUSES = {
  UNPAID: 'UNPAID',
  PENDING: 'PENDING',
  PAID: 'PAID',
  REFUND_PENDING: 'REFUND_PENDING',
  REFUNDED: 'REFUNDED',
} as const;

export type ParcelPaymentStatus =
  (typeof PARCEL_PAYMENT_STATUSES)[keyof typeof PARCEL_PAYMENT_STATUSES];

/**
 * Payment kind — also the value of `parcels.paymentMethod` (PREPAID | COD).
 * docs/business-workflows.md §1.2–1.3, database-design.md §5.5.
 */
export const PAYMENT_KINDS = {
  PREPAID: 'PREPAID',
  COD: 'COD',
} as const;

export type PaymentKind = (typeof PAYMENT_KINDS)[keyof typeof PAYMENT_KINDS];

/** Payment channel (`payments.method`): SSLCOMMERZ | CASH. docs/business-workflows.md §1.3. */
export const PAYMENT_METHODS = {
  SSLCOMMERZ: 'SSLCOMMERZ',
  CASH: 'CASH',
} as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[keyof typeof PAYMENT_METHODS];

/** Payment document statuses. docs/business-workflows.md §1.3. */
export const PAYMENT_STATUSES = {
  INITIATED: 'INITIATED',
  PENDING: 'PENDING',
  PAID: 'PAID',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
  REFUND_PENDING: 'REFUND_PENDING',
  REFUNDED: 'REFUNDED',
} as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[keyof typeof PAYMENT_STATUSES];

/** Delivery failure reasons. docs/business-workflows.md §1.2. */
export const DELIVERY_FAILURE_REASONS = {
  RECIPIENT_UNAVAILABLE: 'RECIPIENT_UNAVAILABLE',
  WRONG_ADDRESS: 'WRONG_ADDRESS',
  RECIPIENT_REFUSED: 'RECIPIENT_REFUSED',
  PHONE_UNREACHABLE: 'PHONE_UNREACHABLE',
  OTHER: 'OTHER',
} as const;

export type DeliveryFailureReason =
  (typeof DELIVERY_FAILURE_REASONS)[keyof typeof DELIVERY_FAILURE_REASONS];

/** Tracking history event types. docs/business-workflows.md §1.4. */
export const TRACKING_EVENT_TYPES = {
  BOOKED: 'BOOKED',
  RECEIVED_AT_ORIGIN: 'RECEIVED_AT_ORIGIN',
  DISPATCHED: 'DISPATCHED',
  RECEIVED_AT_DESTINATION: 'RECEIVED_AT_DESTINATION',
  OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
  DELIVERY_FAILED: 'DELIVERY_FAILED',
  RETRY_SCHEDULED: 'RETRY_SCHEDULED',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
} as const;

export type TrackingEventType = (typeof TRACKING_EVENT_TYPES)[keyof typeof TRACKING_EVENT_TYPES];

/** Actor roles on tracking/audit rows. docs/database-design.md §5.4. */
export const ACTOR_ROLES = {
  CUSTOMER: 'CUSTOMER',
  OPERATOR: 'OPERATOR',
  ADMIN: 'ADMIN',
  SYSTEM: 'SYSTEM',
} as const;

export type ActorRole = (typeof ACTOR_ROLES)[keyof typeof ACTOR_ROLES];

/** Gateway event log enums. docs/database-design.md §5.6. */
export const PAYMENT_EVENT_PROVIDERS = {
  SSLCOMMERZ: 'SSLCOMMERZ',
} as const;

export type PaymentEventProvider =
  (typeof PAYMENT_EVENT_PROVIDERS)[keyof typeof PAYMENT_EVENT_PROVIDERS];

export const PAYMENT_EVENT_TYPES = {
  IPN: 'IPN',
  SUCCESS_RETURN: 'SUCCESS_RETURN',
  FAIL_RETURN: 'FAIL_RETURN',
  CANCEL_RETURN: 'CANCEL_RETURN',
  VALIDATION: 'VALIDATION',
  SYNC: 'SYNC',
} as const;

export type PaymentEventType = (typeof PAYMENT_EVENT_TYPES)[keyof typeof PAYMENT_EVENT_TYPES];

export const PAYMENT_PROCESSING_STATUSES = {
  RECEIVED: 'RECEIVED',
  PROCESSED: 'PROCESSED',
  IGNORED: 'IGNORED',
  ERROR: 'ERROR',
} as const;

export type PaymentProcessingStatus =
  (typeof PAYMENT_PROCESSING_STATUSES)[keyof typeof PAYMENT_PROCESSING_STATUSES];
