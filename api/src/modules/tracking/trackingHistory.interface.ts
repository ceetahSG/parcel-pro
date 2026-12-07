import type { Types } from 'mongoose';
import type {
  ActorRole,
  DeliveryFailureReason,
  ParcelStatus,
  TrackingEventType,
} from '../../constants/index.js';

/** Public-safe branch location captured at event time; never updated. */
export interface ITrackingBranchSnapshot {
  name: string;
  area: string;
  district: string;
}

/**
 * Append-only parcel history (docs/database-design.md §5.4).
 * One row per business event; written in the same transaction as the parcel
 * status transition. Updates and deletes are rejected by the model.
 */
export interface ITrackingHistory {
  parcelId: Types.ObjectId;
  eventType: TrackingEventType;
  /** Previous parcel status; null for BOOKED. */
  fromStatus: ParcelStatus | null;
  toStatus: ParcelStatus;
  /** Branch where the action occurred; null for pre-drop-off events. */
  branchId: Types.ObjectId | null;
  /** Required for DISPATCHED. */
  fromBranchId: Types.ObjectId | null;
  /** Required for DISPATCHED. */
  toBranchId: Types.ObjectId | null;
  branchSnapshot: ITrackingBranchSnapshot | null;
  /** Private; never returned by public tracking; max 200 chars. */
  locationText: string | null;
  /** Null for system events. */
  actorUserId: Types.ObjectId | null;
  actorRole: ActorRole;
  /** Required for DELIVERY_FAILED. */
  failureReason: DeliveryFailureReason | null;
  /** Private operational context; never public; max 500 chars. */
  note: string | null;
  attemptNo: number | null;
  /** Server time when the event occurred (UTC). */
  occurredAt: Date;
  requestId: string | null;
  createdAt: Date;
}
