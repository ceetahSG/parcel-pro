# ParcelPro — Database Design

**Database:** MongoDB (Mongoose for domain models; Better Auth's MongoDB adapter for auth tables)
**Status:** Reviewed against the original schema (2026-12-06); proposed for approval
**Related:** [Requirements](./requirements-analysis.md) · [Business workflows](./business-workflows.md) · [Security](./security-plan.md)

---

## 1. Design principles

1. **MongoDB is used as a transactional document store, not as a schema-less dump.** Enums, required fields, indexes, cross-field checks and service-level invariants are explicit.
2. **Money is stored as integer poisha** (`1 BDT = 100 poisha`). No floating-point arithmetic for fees or payments.
3. **Weight is stored as integer grams.** Billable kilograms are derived consistently.
4. **All timestamps are UTC.** Reporting converts to Asia/Dhaka. The UI displays local time.
5. **Historical facts are snapshotted.** Sender/receiver details, the fee calculation and the branch location at the time of an event are stored with the parcel/history so later profile, branch or price changes do not rewrite history.
6. **Business records are never hard-deleted.** Users are suspended/deactivated; branches are inactivated; parcels, payments and history are retained.
7. **Tracking history is append-only.** There is no update/delete endpoint and the model rejects updates/deletes.
8. **Critical multi-document writes use transactions.** Production MongoDB must be a replica set (Atlas or equivalent).
9. **Unique indexes are the final defence against duplicates**, not just application checks.
10. **Denormalise only where it removes a real cost or preserves history.** Do not duplicate payment amounts onto parcels without a defined consistency rule.
11. **Keep the collection count controlled.** The five proposed domain collections are retained; auth tables are framework-required; `payment_events` and `pricing_rules` are justified additions. `audit_logs` is recommended but not a launch blocker.
12. **The client's original schema is the baseline.** Every original field is accounted for in §2.3 as retained, modified or replaced; no field is removed silently.

---

## 2. Review of the starting point

### 2.1 Original schema (received 2026-12-06)

The client supplied the original collection/attribute list on **2026-12-06**. It is the authoritative baseline and every original field is compared below in §2.3; the final schemas are in §5. Q0 is closed.

Original collections: `users`, `branches`, `parcels`, `payments`, `tracking_histories`.

Original `ContactAddress` (embedded in `parcels.sender` and `parcels.receiver`): `name`, `phone`, `address`, `district`, `area`.

Classification legend:

- **Retained** — kept with the same meaning; validation/indexes may be added.
- **Modified** — kept with the same intent but renamed, retyped, constrained or given defined semantics.
- **Replaced** — the original field is not kept as-is; a safer/structured field (or fields) replaces it. The mapping is explicit.
- **Removed** — deliberately dropped. **No field is removed without a reason recorded here.**

**Result: no original field is classified as Removed.** Every original attribute is either retained, modified or explicitly replaced.

### 2.2 Existing `branches` implementation (audited 2026-12-06)

The initial scaffold at `api/src/modules/branch/` contained a partial branch model. The audit corrected the mechanical and security problems; the remaining schema/feature work belongs to Phase 1.

| Element | Initial issue | Audit outcome |
|---|---|---|
| `IBranch.Name` | Inconsistent casing/API shape | **Fixed** — renamed to `name`; lowerCamelCase used throughout |
| `unique: true` on `name` | Could block legitimate branches | **Fixed** — index is non-unique |
| `unique: true` on `address` | Addresses are not naturally unique | **Fixed** — field renamed to `addressLine`, no unique index |
| `unique: true` on `district` | Many branches per district | **Fixed** — compound non-unique `{ district, area }` index added |
| `unique: true` on `area` | Many branches per area | **Fixed** — see above |
| `unique: true` on `phone` | Not a client requirement | **Fixed** — removed; only `branchCode` is unique |
| No `status` | Cannot implement active/inactive branch rule | **Still missing** — Phase 1 |
| No `division` | Brief references Bangladesh's 8 divisions | **Still missing** — Phase 1 |
| No coordinates | Map is a Should requirement | **Still missing** — Phase 1 |
| No validation | Arbitrary strings accepted | **Partially fixed** — Mongoose length/format validation and `branchCode` normalisation; Zod boundary validation is Phase 1 |
| `getAllBranches` returns all branches | Public listing must show active only | **Still missing** — needs `status` and separate public/admin queries (Phase 1) |
| `POST /branches` had no auth | Anyone could create a branch | **Fixed for now** — the route is not registered until admin authentication/RBAC exists; service/controller kept for Phase 1 |
| Generic `Error` | Produced 500s for validation/not-found/duplicate | **Fixed** — typed `AppError`, global error handler and response envelope |
| File name `branch.inteface.ts` | Typo | **Fixed** — renamed to `branch.interface.ts` |

The original unique indexes were the most serious schema issue: they would have prevented the business from opening more than one branch in a district or area. They are gone. The branch module is now a safe read-only public endpoint (`GET /api/v1/public/branches` and `/:branchCode`); creation and the remaining fields wait for Phase 1.

### 2.3 Field-by-field comparison with the original schema

#### 2.3.1 `users`

| Original field | Classification | Final field | Why |
|---|---|---|---|
| `_id: ObjectId` | **Retained** | `_id: ObjectId` | Primary key; exposed as string `id`. |
| `name: String` | **Retained** | `name: string` | Same meaning; add 2–100 char validation. |
| `email: String` | **Retained** | `email: string` | Same meaning; add lowercase, format and **unique** index (lowercasing makes matching case-insensitive). |
| `role: CUSTOMER \| OPERATOR \| ADMIN` | **Retained** | `role` enum | Same values; make it server-owned so signup/profile cannot escalate. |
| `phone: String` | **Modified** | `phone: string \| null` | Kept, but normalised to `+8801XXXXXXXXX` and validated. Optional because email-first customers may not supply it at signup (Q-31). |
| `employeeId: String` | **Modified** | `employeeId: string \| null` | Kept for staff, but not applicable to customers. Made optional, uppercase/trimmed, **unique sparse**; format and required-for-operator rule tracked in Q-42. |
| — | **New** | `emailVerified: boolean` | Required by Better Auth; drives the email-verification policy (Q-14). |
| — | **New** | `image: string \| null` | Better Auth profile-image field; no binary data in Mongo. |
| — | **New** | `status: ACTIVE \| SUSPENDED \| DEACTIVATED` | Required to enforce suspension on every request; original schema had no account state. |
| — | **New** | `branchId: ObjectId \| null` | Required for `OPERATOR`, null for `CUSTOMER`; original schema had no operator–branch assignment. |
| — | **New** | `statusReason`, `statusChangedAt`, `statusChangedByUserId` | Audit trail for suspension/deactivation. |
| — | **New** | `lastLoginAt` | Security/operations visibility. |
| — | **New** | `createdAt`, `updatedAt` | Better Auth requires timestamps; useful for admin lists. |

**Better Auth coexistence:** `name`, `email`, `emailVerified`, `image`, `createdAt`, `updatedAt` are the Better Auth user fields. `role`, `status`, `phone`, `employeeId`, `branchId` and the status-audit fields are **application fields on the same document**. They must be declared as Better Auth `additionalFields` where required, with server-owned fields marked non-input, and the Mongoose schema must allow them. Do not create a second user collection.

#### 2.3.2 `branches`

| Original field | Classification | Final field | Why |
|---|---|---|---|
| `_id: ObjectId` | **Retained** | `_id` | Primary key. |
| `branchCode: String` | **Retained** | `branchCode` | Same meaning; make **unique**, uppercase, format-validated. |
| `name: String` | **Retained** | `name` | Same meaning; **non-unique** (two branches may share a name in different areas). |
| `address: String` | **Modified** | `addressLine` | Renamed to make clear it is the street-level line, matching `ContactAddress.addressLine`; same data, 5–300 chars, non-unique. |
| `district: String` | **Modified** | `district` enum | Kept, but constrained to the 64 official districts and must belong to `division`. |
| `area: String` | **Retained** | `area` | Same meaning; 2–100 chars, non-unique. |
| `phone: String` | **Modified** | `phone` | Kept, normalised/validated; **not unique** by default (original implementation wrongly made it unique). |
| — | **New** | `division` enum | Required by the brief's 8-division model and to validate `district`. |
| — | **New** | `email: string \| null` | Optional branch contact. |
| — | **New** | `status: ACTIVE \| INACTIVE` | Required for active/inactive branch rules; no hard delete. |
| — | **New** | `location: GeoJSON Point \| null` | Map is a Should requirement; optional coordinates. |
| — | **New** | `deactivatedAt`, `deactivatedByUserId` | Audit for deactivation. |
| — | **New** | `createdAt`, `updatedAt` | Standard timestamps. |

#### 2.3.3 `parcels` and embedded `ContactAddress`

| Original field | Classification | Final field | Why |
|---|---|---|---|
| `_id: ObjectId` | **Retained** | `_id` | Primary key. |
| `trackingId: String` | **Retained** | `trackingId` | Same meaning; **unique**, uppercase, high-entropy, server-generated. |
| `customerId: ObjectId` | **Retained** | `customerId` | Same meaning; reference to `users`; ownership enforced in services. |
| `sender: ContactAddress` | **Modified** | `sender` embedded object | Kept as a **snapshot**, but the address is structured (`addressLine`, `area`, `district`, `division`) and phone is normalised. |
| `receiver: ContactAddress` | **Modified** | `receiver` embedded object | Same as sender; receiver need not be a user; required for delivery. |
| `originBranchId: ObjectId` | **Retained** | `originBranchId` | Same meaning; must reference an active branch at booking. |
| `destinationBranchId: ObjectId` | **Retained** | `destinationBranchId` | Same meaning; may equal origin for same-branch delivery. |
| `currentBranchId: ObjectId` | **Modified** | `currentBranchId: ObjectId \| null` | Kept, but made nullable and given explicit per-status semantics (null in transit / before drop-off). Original had no custody rule. |
| `category: String` | **Retained** | `category: string \| null` | Kept for compatibility; optional controlled value pending Q-41. No pricing effect unless approved. |
| `description: String` | **Retained** | `description` | Same meaning; 1–500 chars, no HTML. |
| `weight: String` | **Replaced** | `weightGrams: integer` (+ `billableWeightKg`) | A string cannot be compared, summed or validated. Store integer grams and derive billable kg server-side. |
| `declaredValue: String` | **Replaced** | `declaredValuePoisha: integer \| null` | Money must be an integer, not a string. Optional pending Q-44; used for liability, not pricing. |
| `deliveryInstructions: String` | **Retained** | `deliveryInstructions: string \| null` | Same meaning; optional, 0–500 chars, private to operators. |
| `parcelStatus: String` | **Replaced** | `status` enum | Free text cannot enforce the lifecycle. Replace with the explicit state machine in §6. |
| `deliveryCharge: Number` | **Replaced** | `deliveryFeePoisha: integer` + `pricing` snapshot | Number risks floating-point money errors; snapshot the rule/version and all calculated values so later price changes do not rewrite history. |
| `totalPayable: Number` | **Replaced** | `totalDuePoisha: integer` | Same business intent, but integer poisha and **defined per payment method** (prepaid = delivery fee; COD = delivery fee + product amount). |
| `paymentStatus: String` | **Modified** | `paymentStatus` enum | Kept, but constrained to `UNPAID \| PENDING \| PAID \| REFUND_PENDING \| REFUNDED`; free text cannot drive payment rules. |
| — | **New** | `paymentMethod: PREPAID \| COD` | Original schema had payment status but no parcel-level method; COD/prepaid rules require it and it is immutable after booking. |
| — | **New** | `codProductAmountPoisha: integer` | Required to calculate COD money collected on the sender's behalf (Q-05). |
| — | **New** | `clientRequestId` | Booking idempotency: a retried submit must not create a second parcel. |
| — | **New** | `pricing` embedded snapshot | Preserves the rule ID/version, district pair, base/extra-kg fees and calculated fee at booking time. |
| — | **New** | `estimatedDeliveryDate`, `deliveryAttempts`, `lastFailureReason`, `lastFailureAt` | Public tracking and delivery-failure workflow. |
| — | **New** | `deliveredAt`, `cancelledAt`, `cancelledByUserId`, `cancellationReason` | Terminal-state audit and admin/customer cancellation rules. |
| — | **New** | `version`, `createdAt`, `updatedAt`, `statusUpdatedAt` | Optimistic concurrency and operational ordering. |

**Address field mapping in `ContactAddress`:** original `address` → `addressLine` (**Modified**); original `name`, `phone`, `district`, `area` are **Retained**; `division` is **New** (required for structured district validation and public-tracking privacy).

#### 2.3.4 `payments`

| Original field | Classification | Final field | Why |
|---|---|---|---|
| `_id: ObjectId` | **Retained** | `_id` | Primary key. |
| `parcelId: ObjectId` | **Retained** | `parcelId` | Same meaning; reference to `parcels`. |
| `customerId: ObjectId` | **Retained** | `customerId` | Same meaning; ownership/audit. |
| `transactionId: ObjectId` | **Modified** | `transactionId: string \| null` | **Must be a String, not an ObjectId.** Gateway IDs (`tran_id`, `bank_tran_id`, `val_id`) are opaque strings; an ObjectId would reject valid values, imply a non-existent reference and is impossible for COD. Optional + unique sparse; null for COD. See Q-43. |
| `amount: Number` | **Replaced** | `amountPoisha: integer` (+ `amountDuePoisha`, `amountCollectedPoisha`) | Number risks floating-point money errors. COD also needs to distinguish amount due from cash actually collected (change/overpayment). |
| `currency: String` | **Retained** | `currency: "BDT"` | Same meaning; constrain to `BDT` for Phase 1. |
| `paymentMethod: String` | **Replaced** | `kind` + `method` | The original field conflates **what is being paid** (prepaid vs COD) with **how** (gateway vs cash). Split into `kind: PREPAID \| COD` and `method: SSLCOMMERZ \| CASH` so uniqueness and reporting are unambiguous. |
| — | **New** | `status` enum | Required for attempts, failures, verification and refunds; original schema had no payment lifecycle. |
| — | **New** | `attemptNo` | Supports multiple failed/abandoned prepaid attempts without duplicating a successful one. |
| — | **New** | `gateway` embedded object | Stores `validationId`, `bankTransactionId`, card type/brand, risk level, gateway amount/currency/status; **never** card numbers, CVV or secrets. |
| — | **New** | `idempotencyKey` | Prevents duplicate attempts from double-clicks/retries. |
| — | **New** | `initiatedAt`, `paidAt`, `failedAt`, `cancelledAt`, `failureReason` | Payment audit/reconciliation. |
| — | **New** | `branchId`, `collectedByUserId`, `collectedAt` | COD cash collection must record **where**, **who** and **when** for reconciliation. |
| — | **New** | `refund` embedded object | Manual refund traceability (`status`, `reference`, `amountPoisha`, actor, time, note). |
| — | **New** | `createdAt`, `updatedAt` | Standard timestamps. |

#### 2.3.5 `tracking_histories`

| Original field | Classification | Final field | Why |
|---|---|---|---|
| `_id: ObjectId` | **Retained** | `_id` | Primary key. |
| `parcelId: ObjectId` | **Retained** | `parcelId` | Same meaning; reference to `parcels`; indexed. |
| `status: String` | **Modified** | `toStatus` enum | Same intent (resulting status), but renamed and constrained. `eventType` and `fromStatus` are added because a status alone cannot distinguish dispatch/receive/retry events. |
| `location: String` | **Modified** | `locationText: string \| null` + `branchSnapshot` | Kept as an optional **private** label for non-branch context (e.g. receiver address area), but free text alone is unindexable and can leak PII. Public tracking uses the structured `branchSnapshot`; `locationText` is operator/admin-only, max 200 chars, sanitised. |
| `branchId: String` | **Modified** | `branchId: ObjectId \| null` | Kept, but as a real reference to `branches` (not a string), nullable for customer/system events; snapshot preserves the name if the branch changes. |
| — | **New** | `eventType` enum | Distinguishes `BOOKED`, `DISPATCHED`, `RECEIVED_AT_DESTINATION`, `RETRY_SCHEDULED`, etc., even when the resulting status is the same. |
| — | **New** | `fromStatus` | Enables transition validation/audit. |
| — | **New** | `fromBranchId`, `toBranchId` | Required for transfers/dispatch; supports future multi-hop routing (Q-10). |
| — | **New** | `branchSnapshot` | Public-safe historical location; never rewritten. |
| — | **New** | `actorUserId`, `actorRole` | Who performed the action; `SYSTEM` for automated events. Never exposed publicly. |
| — | **New** | `failureReason`, `attemptNo` | Required for `DELIVERY_FAILED` and retry reporting. |
| — | **New** | `note` | Private operational note; never returned by public tracking. |
| — | **New** | `occurredAt`, `requestId`, `createdAt` | Event time, trace correlation, insert time. |

### 2.4 What the original schema was missing at the relationship/index/validation level

The original attributes are a reasonable starting point, but they cannot enforce the brief's rules on their own:

- **Relationships:** `tracking_histories.branchId` was a string rather than a reference; no actor reference; `payments` had no link to a collecting branch/operator; no user→branch assignment; no pricing-rule reference. MongoDB cannot enforce these, so services must.
- **Indexes:** no unique `email`, `branchCode`, `trackingId`, `(customerId, clientRequestId)` or successful-payment constraint. Duplicate bookings/payments would be possible.
- **Statuses:** `parcelStatus`, `paymentStatus` and history `status` were free strings. They need enums and a single state-machine authority.
- **Money and weight:** `weight`, `declaredValue`, `deliveryCharge`, `totalPayable` and `amount` used strings/Number. This permits invalid values and floating-point errors.
- **COD:** the original `payments` model had one `amount` and no collection metadata, so it could not distinguish a prepaid gateway attempt from cash collected at delivery, nor record branch/collector/time.
- **Auth:** no `status`, `branchId`, `emailVerified`, sessions/accounts/verifications; Better Auth needs these to coexist safely.
- **History immutability:** no timestamps, actor, transition or append-only rule.
- **Pricing:** no versioned rule, so a price change would rewrite the calculation logic for old parcels unless the fee is snapshotted.

---

## 3. Proposed collection map

| Collection | Type | Purpose | Required? |
|---|---|---|---|
| `users` | Domain + auth | Customers, operators and admins; Better Auth user model extended with role/status/branch | Required |
| `sessions` | Auth | Better Auth sessions; TTL expiry | Required by Better Auth |
| `accounts` | Auth | Credential and Google accounts; password/token storage | Required by Better Auth |
| `verifications` | Auth | Password reset and email verification tokens | Required by Better Auth |
| `branches` | Domain | Branch directory, status and location | Required |
| `parcels` | Domain | Booking, routing, status and fee snapshot | Required |
| `tracking_histories` | Domain | Immutable parcel event log | Required |
| `payments` | Domain | Prepaid attempts and COD collections | Required |
| `payment_events` | Supporting | Raw gateway callbacks/IPNs and processing outcome; replay defence | Required for payment safety |
| `pricing_rules` | Supporting | Versioned delivery pricing; supports easy updates | Required |
| `audit_logs` | Supporting | Sensitive admin/auth actions; recommended for traceability | Should |

**Naming note:** Better Auth's schema uses the models `user`, `session`, `account` and `verification`. The installed adapter may support custom model/collection names. Use `users`, `sessions`, `accounts`, `verifications` if the adapter supports mapping; otherwise use the adapter defaults and treat the business `users` collection as the auth user collection. Do not maintain two separate user records. The exact mapping must be verified against the installed Better Auth version during Phase 1.

**Two database access paths:** Better Auth uses the native MongoDB driver; Mongoose is used for domain models. They share the same database. This is acceptable, but collection names and ID types must be standardised. APIs expose IDs as strings; repositories normalise to the storage type at the boundary.

---

## 4. Relationship model

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : "owns"
    USERS ||--o{ ACCOUNTS : "owns"
    USERS ||--o{ VERIFICATIONS : "requests"
    USERS ||--o{ PARCELS : "books as customer"
    USERS ||--o{ TRACKING_HISTORIES : "acts"
    USERS ||--o{ AUDIT_LOGS : "acts"
    BRANCHES ||--o{ USERS : "employs operator"
    BRANCHES ||--o{ PARCELS : "origin"
    BRANCHES ||--o{ PARCELS : "destination"
    BRANCHES ||--o{ PARCELS : "current custody"
    PARCELS ||--o{ TRACKING_HISTORIES : "has immutable events"
    PARCELS ||--o{ PAYMENTS : "has attempts/collections"
    BRANCHES ||--o{ PAYMENTS : "collects COD"
    USERS ||--o{ PAYMENTS : "collects COD"
    PAYMENTS ||--o{ PAYMENT_EVENTS : "emits/receives"
    PRICING_RULES ||--o{ PARCELS : "snapshot version"
```

MongoDB does not enforce foreign keys. The service layer must enforce:

- a parcel's customer exists and is an active customer at booking;
- origin/destination branches exist and are active at booking;
- a current branch, when present, is a real branch;
- an operator's assigned branch exists and is active when assigned;
- a payment's parcel belongs to the stated customer;
- a COD collection's branch matches the parcel's destination/handling branch and collector role;
- a tracking event's parcel exists; actor exists if supplied;
- a branch with references cannot be hard-deleted (and hard deletion is not exposed at all).

### 4.1 Embedded vs referenced decisions

| Data | Decision | Reason |
|---|---|---|
| Sender and receiver details | **Embedded snapshot** in `parcels` | Parcel history must not change when a customer edits their profile; receiver is not necessarily a user |
| Delivery fee and pricing rule values | **Embedded snapshot** in `parcels.pricing` | A later price change must not alter historical parcels |
| Branch reference on parcel | **Referenced by ID** (`originBranchId`, `destinationBranchId`, `currentBranchId`) | Branches are shared entities; status changes independently |
| Branch display data on history | **ID + public-safe snapshot** (`name`, `area`, `district`) | Preserves what the place was called at the time; safe for public tracking |
| Actor on history | **Referenced by ID + role**; no public exposure | Auditability; avoid leaking staff data |
| Payments | **Referenced** by `parcelId` | Multiple attempts; queryable; unique constraints |
| Gateway events | **Referenced** by `paymentId` | Unbounded event stream; append-only audit |
| User's branch | **Referenced** by `branchId` on the user | Operator reassignment must take effect immediately |
| Customer profile | **Referenced** by `customerId` on the parcel | Identity/account data changes over time; parcel keeps sender snapshot |

---

## 5. Collection schemas

Notation: `ObjectId` means a MongoDB ObjectId in domain collections. `userId` values must match the ID type produced by the Better Auth MongoDB adapter; the API always exposes strings. `poisha` fields are integers. `Date` fields are stored in UTC.

### 5.1 `users`

The Better Auth user model extended with business fields. Only one user record per person/email.

| Field | Type | Required | Constraints / notes |
|---|---|---|---|
| `_id` | ObjectId | Yes | Better Auth-generated identity; exposed as `id` string |
| `name` | string | Yes | 2–100 chars, trimmed |
| `email` | string | Yes | Lowercase, trimmed, valid email; **unique** (lowercasing makes uniqueness case-insensitive in effect) |
| `emailVerified` | boolean | Yes | Default `false`; policy for customers is an open question |
| `image` | string \| null | No | Profile picture URL; validated/allowed hosts |
| `phone` | string \| null | No | Normalised Bangladeshi number, e.g. `+8801XXXXXXXXX`; validate `^(?:\+?880|0)1[3-9]\d{8}$` then normalise |
| `employeeId` | string \| null | Conditional | Retained from the original schema. Optional for `CUSTOMER`; required for `OPERATOR`/`ADMIN` once the format is confirmed (Q-42). Uppercase, trimmed, 2–30 chars; **unique sparse**. |
| `role` | enum | Yes | `CUSTOMER \| OPERATOR \| ADMIN`; default `CUSTOMER`; **server-owned, not user input** |
| `status` | enum | Yes | `ACTIVE \| SUSPENDED \| DEACTIVATED`; default `ACTIVE` |
| `branchId` | ObjectId \| null | Conditional | Required for `OPERATOR`; must be `null` for `CUSTOMER`; `null` for `ADMIN` unless a future admin-branch scope is added |
| `statusReason` | string \| null | No | Admin-supplied reason for suspension/deactivation; internal |
| `statusChangedAt` | Date \| null | No | Server-set |
| `statusChangedByUserId` | ObjectId \| null | No | Admin actor |
| `lastLoginAt` | Date \| null | No | Updated on successful login |
| `createdAt` / `updatedAt` | Date | Yes | Better Auth/timestamps |

**Invariants**

- `OPERATOR` ⇔ `branchId != null`.
- Public signup always writes `role = CUSTOMER`, `status = ACTIVE`, `branchId = null`.
- Role/status/branch cannot be changed through profile update or public signup payloads.
- An operator's branch must exist and be active when assigned.
- Suspended/deactivated users can authenticate at the identity layer but are rejected by the application guard (and their sessions are revoked). See [security-plan.md](./security-plan.md).

**Indexes**

- `{ email: 1 }` unique (emails are normalised to lowercase; reconcile with Better Auth's own email index rather than creating a competing collation index).
- `{ employeeId: 1 }` unique, sparse.
- `{ role: 1, status: 1 }`.
- `{ branchId: 1, status: 1 }`.
- `{ phone: 1 }` (non-unique unless the client requires uniqueness).
- `{ createdAt: -1 }` for admin lists.

**Better Auth companion collections**

| Collection | Key fields | Notes |
|---|---|---|
| `sessions` | `id`, `token` (unique), `userId`, `expiresAt`, `ipAddress`, `userAgent`, timestamps | TTL index on `expiresAt`; revoke all sessions on suspension/deactivation and password reset |
| `accounts` | `id`, `accountId`, `providerId` (`credential`, `google`), `userId`, `password` (credential only), OAuth tokens/expiry, timestamps | Unique `{providerId, accountId}`; password/tokens must never be returned by APIs or logs |
| `verifications` | `id`, `identifier`, `value`, `expiresAt`, timestamps | TTL index; single-use password reset/email verification |

**Better Auth field coexistence (verified design):**

- Better Auth's required user fields (`name`, `email`, `emailVerified`, `image`, `createdAt`, `updatedAt`, plus the ID) live on the **same** `users` document as the application fields (`role`, `status`, `phone`, `employeeId`, `branchId`, status-audit fields, `lastLoginAt`).
- Declare application fields in Better Auth's `additionalFields` configuration. Mark `role`, `status`, `branchId`, `employeeId` and the status-audit fields as **not user-input**; they are written only by admin/system services. `phone` may be user-editable with validation, depending on Q-31.
- The MongoDB adapter maps the Better Auth `id` to `_id` (ObjectId). APIs expose `id` as a string; repositories convert at the boundary.
- Better Auth stores password hashes and OAuth tokens in `accounts`, not in `users`. Never add a `password` field to `users`.
- If the installed adapter uses the model/collection name `user`, map it to the `users` collection (or configure the adapter's collection name). Do **not** keep a separate auth user document; verify the exact mapping against the installed Better Auth version in Phase 1.
- Suspension is an application concern: Better Auth may still authenticate the identity, but the API guard rejects non-`ACTIVE` users and revokes sessions.

### 5.2 `branches`

| Field | Type | Required | Constraints / notes |
|---|---|---|---|
| `_id` | ObjectId | Yes | |
| `branchCode` | string | Yes | Uppercase, trimmed; **unique**; e.g. `DHK-01`; format `^[A-Z0-9-]{2,20}$` (confirm client format) |
| `name` | string | Yes | 2–100 chars; not unique |
| `division` | enum | Yes | One of the 8 official divisions: Barishal, Chattogram, Dhaka, Khulna, Mymensingh, Rajshahi, Rangpur, Sylhet |
| `district` | enum | Yes | One of the 64 districts; must belong to `division` |
| `area` | string | Yes | 2–100 chars; e.g. `Motijheel`; not unique |
| `addressLine` | string | Yes | 5–300 chars; not unique |
| `phone` | string | Yes | Normalised BD number; not unique by default |
| `email` | string \| null | No | Branch contact email; validated |
| `status` | enum | Yes | `ACTIVE \| INACTIVE`; default `ACTIVE` |
| `location` | GeoJSON Point \| null | No | `{ type: "Point", coordinates: [longitude, latitude] }`; required only if map is enabled and coordinates are known |
| `deactivatedAt` | Date \| null | No | |
| `deactivatedByUserId` | ObjectId \| null | No | |
| `createdAt` / `updatedAt` | Date | Yes | |

**Rules**

- `branchCode` is the only business-unique field. Do **not** make `district`, `area`, `addressLine`, `name` or `phone` unique without a client decision.
- Only `ACTIVE` branches are selectable for bookings and operator assignment.
- Deactivation is soft; references remain valid.
- If the map is implemented, branches without coordinates can still be listed but not plotted.

**Indexes**

- `{ branchCode: 1 }` unique.
- `{ status: 1, division: 1, district: 1 }`.
- `{ district: 1, area: 1 }`.
- `{ location: "2dsphere" }` (sparse/partial if many nulls; verify Mongo behaviour).
- Text index on `{ name: "text", area: "text", addressLine: "text" }` for public search. For only ~25 branches, anchored regex is also acceptable; choose one and document it.

### 5.3 `parcels`

| Field | Type | Required | Constraints / notes |
|---|---|---|---|
| `_id` | ObjectId | Yes | |
| `trackingId` | string | Yes | Uppercase, **unique**, high-entropy; e.g. `BEC-7K2M-9QX4-TP3N`; generated server-side |
| `customerId` | ObjectId | Yes | Ref `users`; the booking account |
| `clientRequestId` | string | Yes | Idempotency key supplied via the `Idempotency-Key` header (UUID); unique per customer |
| `originBranchId` | ObjectId | Yes | Ref `branches`; active at booking |
| `destinationBranchId` | ObjectId | Yes | Ref `branches`; active at booking; may equal origin |
| `currentBranchId` | ObjectId \| null | No | Physical custody/handling branch; `null` at booking and while in transit |
| `status` | enum | Yes | See state machine below |
| `paymentMethod` | enum | Yes | `PREPAID \| COD`; immutable after booking |
| `paymentStatus` | enum | Yes | `UNPAID \| PENDING \| PAID \| REFUND_PENDING \| REFUNDED` |
| `sender` | embedded object | Yes | `{ name, phone, addressLine, area, district, division }` snapshot; phone normalised; no email needed |
| `receiver` | embedded object | Yes | `{ name, phone, addressLine, area, district, division }` snapshot; required for delivery |
| `category` | string \| null | No | Retained from the original schema; small controlled taxonomy pending Q-41; no pricing effect unless approved |
| `description` | string | Yes | 1–500 chars; no HTML |
| `weightGrams` | integer | Yes | 1 .. `pricingRules.maxWeightGrams`; customer-declared |
| `declaredValuePoisha` | integer \| null | No | Original `declaredValue` converted to integer poisha; ≥ 0; liability reference only, not pricing; cap TBD (Q-44) |
| `billableWeightKg` | integer | Yes | Derived server-side: `max(1, ceil(weightGrams / 1000))` |
| `pricing` | embedded object | Yes | Snapshot: `{ ruleId, ruleVersion, originDistrict, destinationDistrict, isDhakaToDhaka, baseFeePoisha, extraKgFeePoisha, extraKg, deliveryFeePoisha, currency }` |
| `deliveryFeePoisha` | integer | Yes | Denormalised from `pricing` for query convenience; same value |
| `codProductAmountPoisha` | integer | Yes | Default `0`; must be `0` for `PREPAID`; required/non-negative for `COD` |
| `totalDuePoisha` | integer | Yes | `deliveryFeePoisha + codProductAmountPoisha` (for prepaid, product amount is 0) |
| `estimatedDeliveryDate` | Date \| null | No | Business SLA not yet defined; null until confirmed |
| `deliveryAttempts` | integer | Yes | Default `0`; increment on failed delivery |
| `lastFailureReason` | enum \| null | No | See failure reasons |
| `lastFailureAt` | Date \| null | No | |
| `deliveredAt` | Date \| null | No | Set when status becomes `DELIVERED` |
| `cancelledAt` | Date \| null | No | |
| `cancelledByUserId` | ObjectId \| null | No | Customer or Admin actor |
| `cancellationReason` | string \| null | No | Required for admin cancellation; optional customer reason |
| `version` | integer | Yes | Default `0`; optimistic concurrency on non-transition edits |
| `createdAt` / `updatedAt` | Date | Yes | `createdAt` is booking time |
| `statusUpdatedAt` | Date | Yes | Server-set on each transition |

**Parcel status enum**

```
BOOKED
RECEIVED_AT_ORIGIN
IN_TRANSIT
RECEIVED_AT_DESTINATION
OUT_FOR_DELIVERY
DELIVERY_FAILED
DELIVERED
CANCELLED
```

**`currentBranchId` semantics**

- `BOOKED`: `null` — the parcel is still with the customer.
- `RECEIVED_AT_ORIGIN`: origin branch.
- `IN_TRANSIT`: `null` — physically between branches.
- `RECEIVED_AT_DESTINATION`, `OUT_FOR_DELIVERY`, `DELIVERY_FAILED`, `DELIVERED`: destination branch (the handling/return branch).
- `CANCELLED`: last known branch, or `null` if cancelled before drop-off.

This definition makes "at branch now" unambiguous and avoids showing the origin as the current branch while a parcel is in transit.

**Important cross-field rules**

- `originBranchId != destinationBranchId` permits `RECEIVED_AT_ORIGIN → IN_TRANSIT → RECEIVED_AT_DESTINATION → OUT_FOR_DELIVERY`.
- `originBranchId == destinationBranchId` permits `RECEIVED_AT_ORIGIN → OUT_FOR_DELIVERY`; dispatch is invalid.
- `paymentMethod = PREPAID` ⇒ `codProductAmountPoisha = 0` and `totalDuePoisha = deliveryFeePoisha`.
- `paymentMethod = COD` ⇒ `totalDuePoisha = deliveryFeePoisha + codProductAmountPoisha`.
- `declaredValuePoisha` and `category` never change `deliveryFeePoisha` or `totalDuePoisha` unless a future approved rule says otherwise.
- `DELIVERED` ⇒ `deliveredAt != null`; if COD, a successful COD payment exists with `amountCollectedPoisha >= totalDuePoisha`.
- `CANCELLED` ⇒ `cancelledAt != null`; terminal.
- Terminal states (`DELIVERED`, `CANCELLED`) cannot transition again.
- The fee snapshot must equal the pricing rule calculation at booking time.

**Indexes**

| Index | Purpose |
|---|---|
| `{ trackingId: 1 }` unique | Public lookup and non-duplication |
| `{ customerId: 1, createdAt: -1 }` | "My parcels" |
| `{ customerId: 1, clientRequestId: 1 }` unique | Booking idempotency |
| `{ originBranchId: 1, status: 1, createdAt: -1 }` | Booked here / origin dashboard |
| `{ destinationBranchId: 1, status: 1, createdAt: -1 }` | Destined here / incoming |
| `{ currentBranchId: 1, status: 1, createdAt: -1 }` | At branch now |
| `{ status: 1, createdAt: -1 }` | Admin oversight and dashboard counts |
| `{ paymentMethod: 1, paymentStatus: 1 }` | Pending prepaid / COD reporting |
| `{ category: 1, createdAt: -1 }` (optional) | Category filtering if Q-41 approves a taxonomy |
| `{ createdAt: -1 }` | Admin recent parcels |
| `{ receiver.phone: 1 }` (optional) | Operator/admin search if needed; consider privacy |

**Search:** For the customer list, search by Tracking ID exact/prefix and description. For admin, search by Tracking ID, receiver name/phone, customer email. Avoid unindexed regex scans on large collections; at this scale, anchored regex on indexed fields is acceptable. If phone search is required and phone is encrypted later, add a deterministic hash field.

### 5.4 `tracking_histories`

Append-only. One row per business event.

| Field | Type | Required | Constraints / notes |
|---|---|---|---|
| `_id` | ObjectId | Yes | |
| `parcelId` | ObjectId | Yes | Ref `parcels`; indexed |
| `eventType` | enum | Yes | `BOOKED`, `RECEIVED_AT_ORIGIN`, `DISPATCHED`, `RECEIVED_AT_DESTINATION`, `OUT_FOR_DELIVERY`, `DELIVERY_FAILED`, `RETRY_SCHEDULED`, `DELIVERED`, `CANCELLED` |
| `fromStatus` | enum \| null | No | Previous parcel status; null for `BOOKED` |
| `toStatus` | enum | Yes | Resulting parcel status |
| `branchId` | ObjectId \| null | No | Branch where the action occurred; null for customer booking/cancellation before drop-off |
| `fromBranchId` | ObjectId \| null | No | For `DISPATCHED` |
| `toBranchId` | ObjectId \| null | No | For `DISPATCHED` |
| `branchSnapshot` | embedded object \| null | No | Public-safe `{ name, area, district }` at event time |
| `locationText` | string \| null | No | Optional private human-readable context (max 200 chars, sanitised); never returned by public tracking; do not store full addresses/PII |
| `actorUserId` | ObjectId \| null | No | Customer/operator/admin; null for system |
| `actorRole` | enum | Yes | `CUSTOMER \| OPERATOR \| ADMIN \| SYSTEM` |
| `failureReason` | enum \| null | No | Required for `DELIVERY_FAILED` |
| `note` | string \| null | No | Max 500; **private**; may contain operational context; never public |
| `attemptNo` | integer \| null | No | Delivery attempt number for failures/retries |
| `occurredAt` | Date | Yes | Server time when the event occurred |
| `requestId` | string \| null | No | Trace correlation |
| `createdAt` | Date | Yes | Insert time |

**Rules**

- Every parcel status transition writes exactly one history row in the same transaction as the parcel update.
- `DELIVERY_FAILED` must have a `failureReason`.
- `DISPATCHED` must have `fromBranchId` and `toBranchId`.
- `branchSnapshot` is chosen from the branch at write time and is never updated.
- `locationText` is private, optional, sanitised and never returned by public tracking; prefer `branchSnapshot` for public location.
- `note` is never returned by public tracking.
- No update or delete operations are exposed. The Mongoose model rejects `updateOne`, `updateMany`, `findOneAndUpdate`, `deleteOne`, `deleteMany`, `findOneAndDelete`; a database-level restriction is optional hardening (see security plan).
- History survives branch deactivation and user deactivation.

**Indexes**

- `{ parcelId: 1, occurredAt: 1 }` — timeline.
- `{ branchId: 1, occurredAt: -1 }` — branch activity.
- `{ actorUserId: 1, occurredAt: -1 }` — audit.
- `{ eventType: 1, occurredAt: -1 }` — operational reporting.

### 5.5 `payments`

A payment document is either an **online prepaid attempt** or a **COD cash collection**. Multiple failed/abandoned prepaid attempts are allowed; only one successful payment per parcel/kind is allowed.

| Field | Type | Required | Constraints / notes |
|---|---|---|---|
| `_id` | ObjectId | Yes | |
| `parcelId` | ObjectId | Yes | Ref `parcels` |
| `customerId` | ObjectId | Yes | Ref `users`; ownership/audit |
| `transactionId` | string \| null | Conditional | Retained from the original schema. **Must be a String, not an ObjectId.** Stores our merchant gateway transaction ID (`tran_id`). Gateway IDs are opaque strings; an ObjectId would reject valid values and is meaningless for COD. Unique sparse; null for COD. |
| `kind` | enum | Yes | `PREPAID \| COD` (replaces the original overloaded `paymentMethod`) |
| `method` | enum | Yes | `SSLCOMMERZ \| CASH` (the channel; the original `paymentMethod` conflated channel and kind) |
| `status` | enum | Yes | `INITIATED \| PENDING \| PAID \| FAILED \| CANCELLED \| REFUND_PENDING \| REFUNDED` |
| `amountPoisha` | integer | Yes | Amount applied to the parcel: delivery fee for prepaid; amount due for COD |
| `amountDuePoisha` | integer | Yes | For COD: `parcel.totalDuePoisha`; for prepaid: delivery fee |
| `amountCollectedPoisha` | integer \| null | Conditional | COD only; cash received; must be `>= amountDuePoisha` |
| `currency` | string | Yes | `BDT` |
| `gateway` | embedded object \| null | Conditional | SSLCommerz identifiers: `{ name, sessionKey, validationId, bankTransactionId, cardType, cardBrand, riskLevel, gatewayStatus, gatewayAmount, gatewayCurrency }`; `transactionId` is stored top-level; no card numbers |
| `gatewayPageUrl` | string \| null | Conditional | Hosted checkout URL returned at initiation; only returned by the initiation API, never the status API |
| `idempotencyKey` | string \| null | No | Unique sparse; prevents duplicate initiation |
| `attemptNo` | integer | Yes | 1-based per parcel/kind |
| `initiatedAt` | Date \| null | No | Online only |
| `paidAt` | Date \| null | No | Online IPN confirmation or COD collection time |
| `failedAt` | Date \| null | No | |
| `cancelledAt` | Date \| null | No | |
| `failureReason` | string \| null | No | Sanitised gateway/business reason |
| `branchId` | ObjectId \| null | Conditional | COD collecting branch |
| `collectedByUserId` | ObjectId \| null | Conditional | COD operator |
| `collectedAt` | Date \| null | Conditional | COD collection timestamp |
| `refund` | embedded object \| null | No | `{ status, reference, amountPoisha, processedByUserId, processedAt, note }`; manual refund tracking |
| `createdAt` / `updatedAt` | Date | Yes | |

**Why `transactionId` is a String, not an ObjectId:** SSLCommerz returns opaque identifiers (`tran_id`, `bank_tran_id`, `val_id`) that are alphanumeric strings, not MongoDB references. Casting them to `ObjectId` would reject valid gateway values, imply a relationship to a collection that does not exist, and cannot represent COD (which has no gateway transaction). For Stage 13, `transactionId` stores our merchant `tran_id`; `val_id` and `bank_tran_id` are stored under `gateway.*` (Q-43).

**Status semantics**

- Online: `INITIATED` (attempt recorded before gateway session creation) → `PENDING` (session created) → `PAID` (verified) / `FAILED` / `CANCELLED`; `PAID` → `REFUND_PENDING` → `REFUNDED` for manual refunds.
- COD: created directly as `PAID` with `method = CASH` when the destination-branch operator records collection, before the separate delivery confirmation.
- `PAID` means successful prepaid payment or collected COD. It is never set from a client redirect.

**Prepaid vs COD invariants**

| Concern | PREPAID | COD |
|---|---|---|
| When created | At payment initiation (after booking) | At COD collection, not at booking or delivery confirmation |
| `kind` / `method` | `PREPAID` / `SSLCOMMERZ` | `COD` / `CASH` |
| `amountDuePoisha` | `parcel.deliveryFeePoisha` | `parcel.totalDuePoisha` (delivery fee + product amount) |
| `amountCollectedPoisha` | `null` | Required; `>= amountDuePoisha`; difference is change |
| `transactionId` / `gateway` | Required gateway fields | `null` / `null` |
| Collector fields | `null` | `branchId`, `collectedByUserId`, `collectedAt` required |
| Success rule | One `PAID` per parcel via partial unique index | One `PAID` per parcel via partial unique index |
| Parcel effect | On verified `PAID`, parcel `paymentStatus = PAID` | On collection transaction, parcel `paymentStatus = PAID`; delivery is a subsequent operator transaction |
| Refund | Manual `REFUND_PENDING → REFUNDED` on eligible cancellation | No payment exists before delivery; after delivery the parcel is terminal |

**Uniqueness and indexes**

| Index | Type | Purpose |
|---|---|---|
| `{ parcelId: 1, kind: 1 }` | Unique, partial `status = PAID` | One successful prepaid/COD payment per parcel; additional late successes may be separately flagged `REFUND_PENDING` |
| `{ transactionId: 1 }` | Unique, sparse | Prevent reusing a gateway transaction ID |
| `{ "gateway.validationId": 1 }` | Unique, sparse | Prevent processing the same validation twice |
| `{ idempotencyKey: 1 }` | Unique, sparse | Idempotent initiation |
| `{ parcelId: 1, createdAt: -1 }` | Normal | Payment history for a parcel |
| `{ customerId: 1, createdAt: -1 }` | Normal | Customer payment history |
| `{ status: 1, createdAt: -1 }` | Normal | Admin monitoring |
| `{ kind: 1, status: 1, paidAt: -1 }` | Normal | Revenue/COD reporting |
| `{ branchId: 1, kind: 1, status: 1, paidAt: -1 }` | Normal | Branch COD reconciliation |

**Notes**

- `amountPoisha` equals the amount due for COD; `amountCollectedPoisha` records the cash handed over. If the receiver pays more and receives change, the difference is not revenue.
- A COD payment stores the full amount received and returned change as `amountCollectedPoisha - amountDuePoisha`; the amount due itself remains server-derived from the parcel snapshot.
- `amountPoisha` is the amount the payment record represents; `amountDuePoisha` is the immutable snapshot of the parcel amount due at creation, used to validate collection. They are equal in normal Phase 1 flows; both are kept so reconciliation remains explicit if a future adjustment flow is approved.
- Do not mirror `codCollectedPoisha` onto the parcel unless a transaction updates both; the payment collection is the financial source of truth.
- `gateway` must never include full card data, CVV, or raw gateway secrets.
- Refund automation is out of scope; the fields exist so manual refunds are traceable.

### 5.6 `payment_events`

Append-only gateway event log. This is the main defence against forged/replayed notifications and the audit trail for payment outcomes.

| Field | Type | Required | Constraints / notes |
|---|---|---|---|
| `_id` | ObjectId | Yes | |
| `paymentId` | ObjectId | Yes | Ref `payments`; may be null if no matching transaction (then `processingStatus = IGNORED`) |
| `provider` | enum | Yes | `SSLCOMMERZ` |
| `eventType` | enum | Yes | `IPN`, `SUCCESS_RETURN`, `FAIL_RETURN`, `CANCEL_RETURN`, `VALIDATION`, `SYNC` |
| `providerEventId` | string | Yes | **Unique**; deterministic hash of gateway identifiers + status + amount + currency, or gateway event ID if provided |
| `signatureValid` | boolean | Yes | Whether server-side gateway validation authenticated the transaction; not a claim of a separate callback signature |
| `payload` | object | Yes | Allow-listed callback fields only; restricted access and never logged in full |
| `processingStatus` | enum | Yes | `RECEIVED \| PROCESSED \| IGNORED \| ERROR` |
| `result` | string \| null | No | Short outcome description |
| `error` | string \| null | No | Sanitised error |
| `receivedAt` | Date | Yes | |
| `processedAt` | Date \| null | No | |

**Indexes**

- `{ providerEventId: 1 }` unique.
- `{ paymentId: 1, receivedAt: -1 }`.
- `{ processingStatus: 1, receivedAt: 1 }` for retry/reconciliation.
- Append-only; no update/delete from the application. Processing status may be updated once with a guarded update, or record a new event. Prefer immutable event rows plus a separate status update only if needed; document the choice.

### 5.7 `pricing_rules`

Versioned pricing configuration. Supports the brief's "easy to update" requirement without changing historical parcels.

| Field | Type | Required | Constraints / notes |
|---|---|---|---|
| `_id` | ObjectId | Yes | |
| `version` | integer | Yes | **Unique**, increasing |
| `dhakaBaseFeePoisha` | integer | Yes | Seed `6000` (৳60) |
| `outsideBaseFeePoisha` | integer | Yes | Seed `12000` (৳120) |
| `extraKgFeePoisha` | integer | Yes | Seed `2000` (৳20) |
| `freeWeightKg` | integer | Yes | Seed `1` |
| `maxWeightGrams` | integer | Yes | **TBD**; proposed `30000` pending client approval |
| `dhakaDistrict` | string | Yes | Default `"Dhaka"`; makes the "Dhaka" definition explicit and configurable |
| `effectiveFrom` | Date | Yes | When this rule may be used |
| `active` | boolean | Yes | Only one active rule at a time |
| `createdByUserId` | ObjectId \| null | No | Null for seed |
| `createdAt` | Date | Yes | |

**Indexes**

- `{ version: 1 }` unique.
- `{ active: 1 }` unique partial `{ active: true }` — ensures one active rule.
- `{ effectiveFrom: -1 }`.

**Rules**

- The fee calculator and booking use the single active rule whose `effectiveFrom <= now`. If none exists, fail with a configuration error; never silently fall back to hardcoded values.
- Activating a new rule deactivates the previous one in a transaction.
- Each parcel stores the rule ID/version and all calculated values.
- Pricing changes are an admin/operations capability; an admin UI is optional for launch (seed/update script acceptable). If exposed, audit it.

### 5.8 `audit_logs` (recommended, not launch-blocking)

| Field | Type | Required | Notes |
|---|---|---|---|
| `_id` | ObjectId | Yes | |
| `actorUserId` | ObjectId \| null | No | Null for system |
| `actorRole` | enum | Yes | `CUSTOMER \| OPERATOR \| ADMIN \| SYSTEM` |
| `action` | string | Yes | e.g. `USER_SUSPENDED`, `BRANCH_DEACTIVATED`, `PARCEL_CANCELLED_BY_ADMIN`, `PRICING_RULE_ACTIVATED` |
| `entityType` | string | Yes | e.g. `USER`, `BRANCH`, `PARCEL`, `PAYMENT`, `PRICING_RULE` |
| `entityId` | string | Yes | String form of the entity ID |
| `before` | object \| null | No | Redacted changed fields |
| `after` | object \| null | No | Redacted changed fields |
| `ip` | string \| null | No | |
| `userAgent` | string \| null | No | |
| `requestId` | string \| null | No | |
| `createdAt` | Date | Yes | |

Indexes: `{ entityType: 1, entityId: 1, createdAt: -1 }`, `{ actorUserId: 1, createdAt: -1 }`, `{ action: 1, createdAt: -1 }`. Append-only. Never store passwords, tokens, full gateway payloads or unnecessary PII.

---

## 6. State machine

```mermaid
stateDiagram-v2
    [*] --> BOOKED : customer books
    BOOKED --> RECEIVED_AT_ORIGIN : operator receives at origin
    BOOKED --> CANCELLED : customer (owner) or admin

    RECEIVED_AT_ORIGIN --> IN_TRANSIT : origin dispatches (different branch)
    RECEIVED_AT_ORIGIN --> OUT_FOR_DELIVERY : same-branch delivery
    RECEIVED_AT_ORIGIN --> CANCELLED : admin only (status list TBD)

    IN_TRANSIT --> RECEIVED_AT_DESTINATION : destination receives
    IN_TRANSIT --> CANCELLED : admin only (status list TBD)

    RECEIVED_AT_DESTINATION --> OUT_FOR_DELIVERY : destination dispatches for delivery
    RECEIVED_AT_DESTINATION --> CANCELLED : admin only (status list TBD)

    OUT_FOR_DELIVERY --> DELIVERED : confirm delivery (+ COD collected if COD)
    OUT_FOR_DELIVERY --> DELIVERY_FAILED : failure reason required
    OUT_FOR_DELIVERY --> CANCELLED : admin only (TBD)

    DELIVERY_FAILED --> OUT_FOR_DELIVERY : retry
    DELIVERY_FAILED --> CANCELLED : admin only

    DELIVERED --> [*]
    CANCELLED --> [*]
```

The exact admin cancellation set is unresolved. The state machine must remain the single authority; routes must not set `status` directly. See [business-workflows.md](./business-workflows.md) for the transition table.

---

## 7. Index plan summary

Indexes are created explicitly in production; Mongoose `autoIndex` should be disabled outside development. Every query used by a list endpoint must be backed by an index and paginated.

| Collection | Index | Type | Reason |
|---|---|---|---|
| users | `email` | unique (lowercased) | Login/identity |
| users | `employeeId` | unique sparse | Staff identity |
| users | `role,status` | normal | Admin filters |
| users | `branchId,status` | normal | Operators per branch |
| sessions | `token` | unique | Session lookup |
| sessions | `expiresAt` | TTL | Cleanup |
| sessions | `userId` | normal | Revoke all sessions |
| accounts | `providerId,accountId` | unique | OAuth/credential identity |
| branches | `branchCode` | unique | Business uniqueness |
| branches | `status,division,district` | normal | Public listing/filter |
| branches | `location` | 2dsphere | Map |
| parcels | `trackingId` | unique | Public lookup |
| parcels | `customerId,createdAt` | normal | My parcels |
| parcels | `customerId,clientRequestId` | unique | Booking idempotency |
| parcels | `originBranchId,status,createdAt` | normal | Origin views |
| parcels | `destinationBranchId,status,createdAt` | normal | Destination views |
| parcels | `currentBranchId,status,createdAt` | normal | At-branch view |
| parcels | `status,createdAt` | normal | Admin dashboard |
| parcels | `paymentMethod,paymentStatus` | normal | Pending prepaid |
| tracking_histories | `parcelId,occurredAt` | normal | Timeline |
| tracking_histories | `branchId,occurredAt` | normal | Branch activity |
| tracking_histories | `actorUserId,occurredAt` | normal | Audit |
| payments | `parcelId,kind` | unique partial | One successful payment |
| payments | `transactionId` | unique sparse | Duplicate gateway transaction |
| payments | `gateway.validationId` | unique sparse | Duplicate validation |
| payments | `idempotencyKey` | unique sparse | Idempotent initiation |
| payments | `kind,status,paidAt` | normal | Revenue/COD totals |
| payments | `branchId,kind,status,paidAt` | normal | Branch COD reconciliation |
| payment_events | `providerEventId` | unique | Replay defence |
| payment_events | `paymentId,receivedAt` | normal | Payment audit |
| pricing_rules | `version` | unique | Versioning |
| pricing_rules | `active` | unique partial | One active rule |
| audit_logs | `entityType,entityId,createdAt` | normal | Entity audit |
| audit_logs | `actorUserId,createdAt` | normal | Actor audit |

**Caution:** MongoDB has a limit on compound index width and a practical limit on index count per collection. The list above is still small for this domain. Review actual query plans during Phase 8.

---

## 8. Validation and data integrity

### 8.1 Two layers

| Layer | Responsibility |
|---|---|
| API (Zod) | Parse/validate request body, params and query; reject unknown fields; enforce formats and cross-field request rules |
| Mongoose | Enforce schema types, required fields, enums, max lengths, refs, indexes; reject invalid writes from any code path |

Mongoose validation is not a substitute for request validation: it does not know the current branch status, ownership or state transition rules.

### 8.2 Business validations

- **Users:** operator branch required and active; role/status server-owned; email unique; phone format; `employeeId` unique sparse when present; cannot suspend self/last admin.
- **Branches:** code unique and uppercase; district belongs to division; status valid; cannot select inactive for booking/assignment.
- **Parcels:** unique Tracking ID; customer exists; both branches exist and active at booking; weight within rule; `category` in the approved list if supplied; `declaredValuePoisha` non-negative and within cap; COD amount rules; fee snapshot equals rule calculation; status transition allowed; terminal states immutable; cancellation actor/rule; delivery requires COD collection if applicable.
- **Histories:** event matches transition; failure reason required; branch/actor consistency; no update/delete.
- **Payments:** amount/currency match; one `PAID` payment per parcel/kind; COD collected >= due; server-side gateway validation; `transactionId` string/unique when present; status transition allowed; refund fields only by admin/manual process.
- **Pricing:** exactly one active rule; non-negative fees; max weight positive; version unique.

### 8.3 Normalisation

- Emails lowercase.
- Branch codes uppercase.
- Employee IDs uppercase/trimmed.
- Tracking IDs uppercase; input lookup trimmed and case-normalised.
- Phone numbers normalised to `+8801XXXXXXXXX` on write; display as local `01XXXXXXXXX` where appropriate.
- District/division names canonical (official English spelling).
- Parcel categories canonical uppercase if the Q-41 list is approved.
- Enum values uppercase; API documents them.
- No HTML in text fields; escape on render; sanitise if rich text is ever added (it is not required).

### 8.4 Referential integrity without foreign keys

Because MongoDB lacks foreign keys:

- Services resolve and validate references before writes.
- No hard-delete endpoints for users, branches, parcels, payments or history.
- Deleting a user/branch is not part of the requirements; deactivate instead.
- Use transactions where a reference and its dependent record must be created together.
- Periodic integrity checks (Phase 8) can detect orphaned records.

---

## 9. Transactions and concurrency

Production MongoDB must be a replica set. Atlas provides this by default.

| Operation | Transaction boundary |
|---|---|
| Booking | Insert parcel + insert `BOOKED` history (and idempotency outcome) |
| Status transition | Conditional parcel update + insert history |
| Delivery + COD | Parcel → `DELIVERED` + COD payment insert + history insert |
| Payment confirmation | Payment → `PAID` + parcel `paymentStatus = PAID` + mark event processed |
| Cancellation | Parcel → `CANCELLED` + history + payment → `REFUND_PENDING`/`CANCELLED` as applicable |
| Pricing activation | Deactivate old rule + activate new rule |

Concurrency rules:

- **Booking:** unique `(customerId, clientRequestId)` and unique `trackingId`; duplicate request returns the existing parcel.
- **Transition:** update with a predicate on the expected current status and branch; if no document matches, return `409 INVALID_STATE_TRANSITION` (or `404` if branch scope hides it). Only one concurrent transition wins.
- **Payment:** unique successful-payment partial index; conditional update from non-terminal status; duplicate IPN returns the already-processed result.
- **COD:** unique `(parcelId, kind=COD)` successful index; conditional delivery update prevents two collections.
- **Version field:** use `version` for general edits (profile/branch) where lost updates matter; state transitions primarily use status predicates.

If transactions cannot be used in a local environment, the same invariants must still be enforced with conditional updates and idempotency. Do not rely on "check then write" without a unique index or predicate.

---

## 10. Data lifecycle and retention

| Data | Lifecycle |
|---|---|
| Users | Never hard-delete; `SUSPENDED`/`DEACTIVATED`; retain for parcel/payment history |
| Branches | Never hard-delete; `INACTIVE`; retain references |
| Parcels | Retain indefinitely; terminal states immutable |
| Tracking histories | Append-only; retain indefinitely |
| Payments | Retain indefinitely for financial traceability |
| Payment events | Retain at least as long as the payment; recommend same retention |
| Sessions | TTL on `expiresAt` |
| Verifications | TTL on `expiresAt` |
| Audit logs | Retain per policy (proposed 1–2 years; not specified) |
| Application logs | 30–90 days; redact PII and secrets |
| Backups | Daily; retention proposed 30 days; periodic restore test |

Open questions: formal retention period for personal data, backup RPO/RTO, and whether the client needs data export/deletion. Do not delete history to satisfy an account deletion request without a legal/policy decision.

---

## 11. Seed data and migration

### 11.1 Seed

- One active `pricing_rules` document with the brief's rates (max weight pending).
- The client's initial ~10 branches (names, codes, divisions, districts, areas, phones, coordinates if available).
- First Admin account via a one-time setup command using environment-provided credentials; force password change.
- Demo operator per demo branch and a demo customer for acceptance testing.
- Optional demo parcels covering: prepaid paid, prepaid unpaid, COD in transit, delivered COD, failed delivery.

### 11.2 Migration

This is a greenfield database, so no production migration is required. If the client has existing registers/spreadsheets:

- Import is **not** in the stated scope; treat it as a separate data-migration task.
- If required, define source mapping, deduplication, Tracking ID assignment, and historical timestamps before import.
- Do not invent historical tracking events; import only what is verifiable.

#### 11.2.1 Legacy `branches` field-name migration (dev/staging data)

The two pre-existing `branches` documents in the dev database were written before the schema correction and still carry the legacy keys `Name` and `address` instead of `name` and `addressLine` (see §2.2). The database also still has stale **unique** indexes on `Name`, `address`, `district`, `area` and `phone`, which contradict the rule that `branchCode` is the only business-unique field and would block a second branch in the same district.

`api/scripts/migrate-branch-fields.ts` handles both:

- **Dry-run by default** — running the script with no flags only prints a report; it performs no writes.
- **`--apply`** — exports a full JSON backup of the collection to `api/backups/branches-<timestamp>.json` *before* any write, then renames fields and drops the stale unique indexes.
- **Idempotent** — re-running reports "already migrated" and changes nothing.
- **No data loss** — the legacy key is removed only in the same atomic update that writes the new key, and only when the new key is absent and the legacy value is a non-empty string. Documents where both keys exist (conflicts) or where the legacy value is malformed are reported and left untouched; they require manual review.
- **`--rollback <backup-file>`** — restores every document exactly from a backup file (documents are replaced field-for-field; dropped indexes are not restored because they were stale by design).
- **Production guard** — `--apply`/`--rollback` refuse to run when `NODE_ENV=production` unless `--allow-production` is also passed.

**Status: the script has been written, type-checked and linted, but has NOT been executed.** Execution requires explicit approval and should follow: dry-run → review report → backup → `--apply` → re-run dry-run (expect "nothing to do"). Rollback is the backup file produced by that same run.

Backups created by the script live in `api/backups/` and are git-ignored (they contain database documents).

### 11.3 Index creation

- Development: Mongoose may create indexes automatically.
- Production: disable `autoIndex`; run an explicit, reviewed index-creation script during deployment.
- Build indexes before launch; monitor index build impact.
- Ensure unique indexes exist **before** opening bookings/payments.

### 11.4 Parcel domain models — implementation status (2026-12-07, Stage 7)

The schema above is now implemented as Mongoose models. **No booking, delivery, payment or branch-operation APIs exist yet** (Stage 7 is models + tests only), and **no database connection was opened**: nothing in the running API imports these models yet, so no index has been built against any environment.

| Collection | Model | Files |
|---|---|---|
| `parcels` | `Parcel` | `api/src/modules/parcel/parcel.model.ts`, `parcel.interface.ts` |
| `tracking_histories` | `TrackingHistory` | `api/src/modules/tracking/trackingHistory.model.ts`, `trackingHistory.interface.ts` |
| `payments` | `Payment` | `api/src/modules/payment/payment.model.ts`, `payment.interface.ts` |
| `payment_events` | `PaymentEvent` | `api/src/modules/payment/paymentEvent.model.ts` |
| `pricing_rules` | `PricingRule` | `api/src/modules/pricing/pricingRule.model.ts`, `pricingRule.interface.ts` |
| `audit_logs` | — | **Not created.** §5.8 is recommended, not launch-blocking; out of Stage 7 scope. |

Shared enums live in `api/src/constants/index.ts` (`PARCEL_STATUSES`, `PARCEL_PAYMENT_STATUSES`, `PAYMENT_KINDS`, `PAYMENT_METHODS`, `PAYMENT_STATUSES`, `DELIVERY_FAILURE_REASONS`, `TRACKING_EVENT_TYPES`, `ACTOR_ROLES`, payment-event enums).

**Indexes.** Exactly the §7 plan for these collections, with three notes:

- **Optional indexes skipped:** `parcels.category` (taxonomy pending Q-41) and `parcels.receiver.phone` (privacy trade-off, Q-30).
- **"Unique sparse" → partial unique `$type: 'string'`** for `payments.transactionId`, `payments.idempotencyKey` and `payments.gateway.validationId`. A sparse index still indexes *explicit* `null`s (every payment stores `transactionId: null` by default), so the second COD payment would collide. The partial form implements the documented intent — "at most one non-null value" — safely with nullable fields.
- **`tracking_histories` has no `updatedAt`** (`timestamps: { createdAt: true, updatedAt: false }`), consistent with append-only rows.

**Validation enforced at the schema layer** (Zod remains the request layer — §8.1):

- Integer poisha and integer grams everywhere (`integerValidator` in `api/src/utils/validation.ts`), with `min` bounds; negative/fractional money and weight rejected.
- Enums for every documented status/kind/method/event/actor/reason; phones normalised to `+8801XXXXXXXXX` by a setter; Tracking IDs uppercased (pattern deliberately loose — format is Q-25); `clientRequestId` must be a UUID; `transactionId` is a **String**, never ObjectId (§5.5).
- Documented derivations recomputed on every validation: `billableWeightKg = max(1, ceil(weightGrams / 1000))` and `totalDuePoisha = deliveryFeePoisha + codProductAmountPoisha`.
- Cross-field rules from §5.3/§5.4/§5.5 are **rejected, never silently repaired**: PREPAID ⇒ COD amount 0; `CANCELLED ⇒ cancelledAt`; `DELIVERED ⇒ deliveredAt`; `DELIVERY_FAILED ⇒ lastFailureReason`; the `currentBranchId` semantics table (BOOKED/IN_TRANSIT null; RECEIVED_AT_ORIGIN = origin; destination-side statuses = destination; CANCELLED unconstrained); DISPATCHED ⇒ from/to branch; COD ⇒ collector fields + collected ≥ due + no gateway data; PREPAID ⇒ gateway `transactionId` + `gateway` present + no cash fields; `PAID ⇒ paidAt`; refund details ⇒ `REFUND_PENDING|REFUNDED`.
- **Append-only:** `TrackingHistory` rejects `updateOne`, `updateMany`, `findOneAndUpdate`, `replaceOne`, `findOneAndReplace`, `deleteOne`, `deleteMany`, `findOneAndDelete` at the model level (query *and* document context) — verified to throw **without a database connection**. `PaymentEvent` is append-only except one guarded update limited to `processingStatus`/`result`/`error`/`processedAt` (the §5.6 documented choice); deletes are always rejected and replays are absorbed by the unique `providerEventId` index.

**Deliberately not enforced in the schema** (service layer, later phases): state-machine transition rules (§6) — enforced with status-predicate conditional updates in Phase 2/3; `weightGrams` against the active rule's `maxWeightGrams` and fee-snapshot-equals-rule-calculation — booking-time checks that need a rule read; `DELIVERED ⇒ successful COD payment exists` — cross-collection, enforced in the delivery transaction; branch/customer existence and active status — services resolve references before writes (§8.4).

**Caveats:** Mongoose `bulkWrite` does not run middleware — services must never `bulkWrite` history/event rows; DB-level hardening (read-only role or collection validator) remains the Q-29 client decision. See [open-questions.md §11](./open-questions.md#11-stage-7-model-decisions-and-documented-stops-2026-12-07) for the full list of stops (Q-04/Q-25/Q-41/Q-43/Q-44) and the decisions taken.

---

## 12. Summary of recommended changes

Every original field is classified in §2.3. **No original attribute was silently removed.** The table below summarises the net changes.

| Initial collection | Recommended change |
|---|---|
| `users` | Retain `_id`, `name`, `email`, `role`, `phone`, `employeeId`; modify `phone`/`employeeId` validation and uniqueness; add Better Auth-required fields (`emailVerified`, `image`, timestamps) plus `status`, `branchId`, status-audit fields and `lastLoginAt`; one user document, server-owned role/branch; unique normalised email; unique sparse `employeeId`; revoke sessions on suspension |
| `branches` | Retain `_id`, `branchCode`, `name`, `district`, `area`, `phone`; rename `address` → `addressLine`; remove incorrect unique indexes on name/address/district/area/phone; add `division`, `status`, `email`, `location`, deactivation audit + timestamps; unique `branchCode` only; validation; separate public/admin queries |
| `parcels` | Retain `_id`, `trackingId`, `customerId`, `sender`, `receiver`, branch IDs, `category`, `description`, `deliveryInstructions`, `paymentStatus`; replace `weight` → `weightGrams` + `billableWeightKg`, `declaredValue` → `declaredValuePoisha`, `parcelStatus` → `status` enum, `deliveryCharge` → `deliveryFeePoisha` + `pricing` snapshot, `totalPayable` → `totalDuePoisha`; add `paymentMethod`, `codProductAmountPoisha`, idempotency, delivery/failure/cancellation fields, version + timestamps; add indexes |
| `tracking_histories` | Retain `_id`, `parcelId`; modify `status` → `toStatus` enum, `branchId` → ObjectId, and `location` → private `locationText`; add public-safe `branchSnapshot`, `eventType`, `fromStatus`, from/to branch, actor, failure reason, note, attempt number, timestamps; make append-only; add indexes |
| `payments` | Retain `_id`, `parcelId`, `customerId`, `currency`; modify `transactionId` to **String** (gateway ID; null for COD); replace `amount` → integer poisha fields (`amountPoisha`, `amountDuePoisha`, `amountCollectedPoisha`); replace overloaded `paymentMethod` with `kind` + `method`; add status, gateway metadata, idempotency, attempt number, collector/branch/time, refund tracking, timestamps; unique successful payment per parcel/kind; add `payment_events` |
| New | `pricing_rules` (configurable/versioned fees), `payment_events` (payment safety/replay defence), `audit_logs` (recommended) |
| Auth | Add Better Auth `sessions`, `accounts`, `verifications` collections; application fields coexist on `users` |

---

## 13. Database open questions

See [open-questions.md](./open-questions.md) for full detail. Q0 is resolved. The schema decisions that still need client input are:

- Q-41/Q-44 — parcel `category` taxonomy and declared-value/liability policy.
- Q-42 — `employeeId` format, uniqueness and whether operators must have one.
- Q-43 — SSLCommerz identifier mapping (`tran_id` / `bank_tran_id` / `val_id`); resolved for Stage 13.
- Q-01/Q-02 — definition of Dhaka and branch/district pricing.
- Q-04/Q-05 — max weight and COD product amount.
- Q-10 — direct vs multi-hop transfers.
- Q-11 — admin cancellation statuses and refunds.
- Q-12/Q-32 — payment attempt expiry and whether the method can change.
- Q-15/Q-16 — staff Google login and operator credential provisioning.
- Q-17 — branch deactivation with in-flight parcels.
- Q-23 — data retention and account deletion.
- Q-19/Q-20/Q-24 — map, email and hosting providers.
