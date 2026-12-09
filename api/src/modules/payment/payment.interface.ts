import type { Types } from 'mongoose';
import type {
  PaymentEventType,
  PaymentEventProvider,
  PaymentKind,
  PaymentMethod,
  PaymentProcessingStatus,
  PaymentStatus,
} from '../../constants/index.js';

/** SSLCommerz identifiers only — never card numbers, CVV or secrets. §5.5. */
export interface IPaymentGateway {
  name: string;
  /** SSLCommerz session key, required to query unsuccessful attempts. */
  sessionKey?: string | null;
  validationId?: string | null;
  bankTransactionId?: string | null;
  cardType?: string | null;
  cardBrand?: string | null;
  riskLevel?: string | null;
  gatewayStatus?: string | null;
  /** Integer poisha as captured (gateway Taka values converted on write). */
  gatewayAmount?: number | null;
  gatewayCurrency?: string | null;
}

/** Manual refund tracking; refund automation is out of scope. §5.5. */
export interface IPaymentRefund {
  status: 'REFUND_PENDING' | 'REFUNDED';
  reference?: string | null;
  amountPoisha: number;
  processedByUserId?: Types.ObjectId | null;
  processedAt?: Date | null;
  note?: string | null;
}

/**
 * A payment document is either an online prepaid attempt or a COD cash
 * collection (docs/database-design.md §5.5). Multiple failed attempts are
 * allowed; a partial unique index allows only one successful payment per
 * parcel/kind.
 */
export interface IPayment {
  parcelId: Types.ObjectId;
  customerId: Types.ObjectId;
  /**
   * Merchant gateway transaction id (`tran_id`) — MUST stay a String:
   * gateway ids are opaque, not ObjectIds (§5.5; Q-43 decides the exact
   * identifier mapping). Null for COD.
   */
  transactionId: string | null;
  kind: PaymentKind;
  /** Channel: SSLCOMMERZ | CASH (distinct from kind). */
  method: PaymentMethod;
  status: PaymentStatus;
  /** Integer poisha this record represents. */
  amountPoisha: number;
  /** Immutable snapshot of the parcel amount due at creation. */
  amountDuePoisha: number;
  /** COD only; cash received; must be >= amountDuePoisha. */
  amountCollectedPoisha: number | null;
  currency: string;
  gateway: IPaymentGateway | null;
  /** Hosted checkout URL returned only by payment initiation; never public status. */
  gatewayPageUrl: string | null;
  /** Unique sparse; prevents duplicate initiation. */
  idempotencyKey: string | null;
  /** 1-based per parcel/kind. */
  attemptNo: number;
  initiatedAt: Date | null;
  paidAt: Date | null;
  failedAt: Date | null;
  cancelledAt: Date | null;
  failureReason: string | null;
  /** COD collecting branch. */
  branchId: Types.ObjectId | null;
  collectedByUserId: Types.ObjectId | null;
  collectedAt: Date | null;
  refund: IPaymentRefund | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Append-only gateway event log (docs/database-design.md §5.6) — the defence
 * against forged/replayed notifications.
 */
export interface IPaymentEvent {
  /** Null when no matching transaction exists (then processingStatus = IGNORED). */
  paymentId: Types.ObjectId | null;
  provider: PaymentEventProvider;
  eventType: PaymentEventType;
  /** Unique; deterministic hash of gateway identifiers + status + amount. */
  providerEventId: string;
  signatureValid: boolean;
  /** Raw gateway payload; restricted access; never logged in full. */
  payload: Record<string, unknown>;
  processingStatus: PaymentProcessingStatus;
  result: string | null;
  error: string | null;
  receivedAt: Date;
  processedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
