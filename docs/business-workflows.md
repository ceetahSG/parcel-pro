# ParcelPro — Business Workflows

**Status:** Proposed for review
**Related:** [Requirements](./requirements-analysis.md) · [Database design](./database-design.md) · [API design](./api-design.md) · [Security plan](./security-plan.md)

This document is the implementation reference for business rules. If a route, service or UI conflicts with this document, the document wins until the client approves a change.

---

## 1. Canonical enums

### 1.1 User

```
role:   CUSTOMER | OPERATOR | ADMIN
status: ACTIVE | SUSPENDED | DEACTIVATED
```

### 1.2 Parcel

```
status:         BOOKED | RECEIVED_AT_ORIGIN | IN_TRANSIT |
                RECEIVED_AT_DESTINATION | OUT_FOR_DELIVERY |
                DELIVERY_FAILED | DELIVERED | CANCELLED
paymentMethod:  PREPAID | COD
paymentStatus:  UNPAID | PENDING | PAID | REFUND_PENDING | REFUNDED
failureReason:  RECIPIENT_UNAVAILABLE | WRONG_ADDRESS | RECIPIENT_REFUSED |
                PHONE_UNREACHABLE | OTHER
```

### 1.3 Payment

```
kind:    PREPAID | COD
method:  SSLCOMMERZ | CASH
status:  INITIATED | PENDING | PAID | FAILED | CANCELLED |
         REFUND_PENDING | REFUNDED
```

### 1.4 Tracking event

```
BOOKED | RECEIVED_AT_ORIGIN | DISPATCHED | RECEIVED_AT_DESTINATION |
OUT_FOR_DELIVERY | DELIVERY_FAILED | RETRY_SCHEDULED | DELIVERED | CANCELLED
```

---

## 2. Parcel lifecycle

```mermaid
stateDiagram-v2
    [*] --> BOOKED : Customer books
    BOOKED --> RECEIVED_AT_ORIGIN : receive-origin
    BOOKED --> CANCELLED : customer (owner) / admin

    RECEIVED_AT_ORIGIN --> IN_TRANSIT : dispatch (different branch)
    RECEIVED_AT_ORIGIN --> OUT_FOR_DELIVERY : out-for-delivery (same branch)
    RECEIVED_AT_ORIGIN --> CANCELLED : admin (status list TBD)

    IN_TRANSIT --> RECEIVED_AT_DESTINATION : receive-destination
    IN_TRANSIT --> CANCELLED : admin (status list TBD)

    RECEIVED_AT_DESTINATION --> OUT_FOR_DELIVERY : out-for-delivery
    RECEIVED_AT_DESTINATION --> CANCELLED : admin (status list TBD)

    OUT_FOR_DELIVERY --> DELIVERED : deliver (payment must be PAID)
    OUT_FOR_DELIVERY --> DELIVERY_FAILED : fail (reason required)
    OUT_FOR_DELIVERY --> CANCELLED : admin (TBD)

    DELIVERY_FAILED --> OUT_FOR_DELIVERY : retry
    DELIVERY_FAILED --> CANCELLED : admin

    DELIVERED --> [*]
    CANCELLED --> [*]
```

`DELIVERED` and `CANCELLED` are terminal. No action may change them.

---

## 3. Transition table

| # | Action | Actor | From | To | Branch condition | Required checks | Side effects | History event |
|---|---|---|---|---|---|---|---|---|
| T1 | `receive-origin` | Operator | `BOOKED` | `RECEIVED_AT_ORIGIN` | Operator branch = `originBranchId` | Branch active; parcel not cancelled; actor active | `currentBranchId = origin`; `statusUpdatedAt` | `RECEIVED_AT_ORIGIN` |
| T2 | `dispatch` | Operator | `RECEIVED_AT_ORIGIN` | `IN_TRANSIT` | Operator branch = origin/current | `origin != destination`; destination active; branch active | `currentBranchId = null`; `fromBranchId/toBranchId` recorded | `DISPATCHED` |
| T3 | `receive-destination` | Operator | `IN_TRANSIT` | `RECEIVED_AT_DESTINATION` | Operator branch = `destinationBranchId` | Branch active; actor active | `currentBranchId = destination` | `RECEIVED_AT_DESTINATION` |
| T4 | `out-for-delivery` | Operator | `RECEIVED_AT_ORIGIN` (same branch only) or `RECEIVED_AT_DESTINATION` | `OUT_FOR_DELIVERY` | Operator branch = destination/current | Same-branch only when origin = destination; otherwise must be at destination | `currentBranchId = destination` | `OUT_FOR_DELIVERY` |
| T5 | `deliver` | Operator | `OUT_FOR_DELIVERY` | `DELIVERED` | Operator branch = destination | `paymentStatus = PAID`; for COD, collection is already recorded | `deliveredAt`; conditional status update and tracking history in a transaction | `DELIVERED` |
| T6 | `fail` | Operator | `OUT_FOR_DELIVERY` | `DELIVERY_FAILED` | Operator branch = destination | Reason from enum required; no COD payment | `deliveryAttempts += 1`; `lastFailureReason/At`; `currentBranchId = destination` | `DELIVERY_FAILED` |
| T7 | `retry` | Operator | `DELIVERY_FAILED` | `OUT_FOR_DELIVERY` | Operator branch = destination | Attempt policy TBD; branch active | `currentBranchId = destination` | `RETRY_SCHEDULED` |
| T8 | `cancel` | Customer owner | `BOOKED` | `CANCELLED` | Owner's parcel | Not received at branch | `cancelledAt/By`; payment handling | `CANCELLED` |
| T9 | `cancel` | Admin | Non-terminal statuses (list TBD) | `CANCELLED` | None | Reason required; refund handling | `cancelledAt/By/Reason`; payment handling; audit | `CANCELLED` |

**All transitions** must use a conditional update on the current status and branch. If the predicate fails, return `409 INVALID_STATE_TRANSITION` (or `404` if branch scope hides the parcel). Never read the parcel, decide in application memory, and write unconditionally.

---

## 4. Workflow: customer registration and authentication

### 4.1 Email/password registration

1. Visitor submits name, email, password.
2. Validate email format, password policy, name length.
3. Better Auth creates the user and credential account.
4. Application forces `role = CUSTOMER`, `status = ACTIVE`, `branchId = null`; ignores any role/status/branch in the request.
5. Session is created (or email verification is required, depending on policy).
6. Customer is redirected to the customer area.

Rules:

- Duplicate email → safe conflict message; do not reveal whether an account exists through password-reset responses.
- Password hashing is managed by Better Auth; never log or store plaintext.
- Public signup can never create an operator or admin.

### 4.2 Google registration/sign-in

1. Better Auth handles Google OAuth.
2. Match by verified email if an account exists.
3. New Google user → `CUSTOMER` only.
4. Existing staff account → role is loaded from the database; Google identity does not change it.
5. Account-linking policy (customer email that later becomes staff, or staff using Google) is an open question.

### 4.3 Login and suspension

1. Authenticate with Better Auth.
2. Load fresh user record.
3. If `status != ACTIVE`, reject with `403 ACCOUNT_INACTIVE`; do not issue a usable session.
4. On every authenticated request, re-check status (and role/branch) from the database. Do not trust a stale cookie payload.
5. Admin suspend/deactivate:
   - set `status`, `statusReason`, `statusChangedAt/By`;
   - delete the user's sessions;
   - write an audit entry (if audit logs are enabled);
   - the next request is rejected even if a cookie was already issued.

### 4.4 Password reset

1. Request reset by email.
2. Always return a generic success response.
3. Send a single-use, expiring token link via email.
4. On reset: validate token, update password, revoke all sessions, invalidate the token.
5. Unknown/expired token → safe error.

### 4.5 Profile

- Customer can update name, phone and profile picture.
- Email change is **not** included; see open question.
- Role, status, branch, email verification and password are not editable through profile update.
- Image upload: validate type/size; store externally; save a controlled URL.

---

## 5. Workflow: parcel booking

### 5.1 Preconditions

- Authenticated, `ACTIVE` customer.
- Origin and destination branches exist and are `ACTIVE`.
- Weight is within the active pricing rule's maximum.
- Sender and receiver required fields are present and valid.
- Payment method is `PREPAID` or `COD`.
- COD product amount is present (including zero) for COD, and zero/omitted for prepaid.
- Idempotency key/client request ID is present.

### 5.2 Steps

1. Validate request with Zod.
2. Load active pricing rule; if none, fail with `CONFIGURATION_ERROR` (503).
3. Load branches; verify active.
4. Normalise phone numbers and text.
5. Compute billable kg and fee on the server.
6. Build the pricing snapshot.
7. Generate a high-entropy Tracking ID; retry on the rare collision.
8. Create the parcel with `status = BOOKED`, `paymentStatus = UNPAID`, `currentBranchId = null`, `version = 0`.
9. Insert `BOOKED` history in the same transaction.
10. Return the parcel summary, Tracking ID and fee breakdown.

If the request is a duplicate (`customerId + clientRequestId`), return the existing parcel instead of creating another.

**Implementation (Stage 9, 2026-12-07):**

- **Actual execution order:** Zod validation at the route (`.strict()` body, required UUID `Idempotency-Key`) → idempotency fast path (same key + same payload → return the original parcel with `200`; different payload → `409 IDEMPOTENCY_CONFLICT`) → branch load and `ACTIVE` check (it must run first because the quote takes the branches' districts) → `quoteFee` from the pricing service, which serves list steps 2 and 5–6 together (`INVALID_WEIGHT` and `503 CONFIGURATION_ERROR` surface here) → COD amount rules → build both documents → persist. No §5.7 failure row depends on this ordering, but simultaneous failures resolve branch-first (400 before 503).
- **Tracking ID:** `PP-` + 12 uppercase hex characters — 48 bits of entropy per attempt from `crypto.randomBytes`, matching the schema pattern (`^[A-Z0-9]+(?:-[A-Z0-9]+)*$`, 6–64 chars). The database unique index is the authority: a duplicate key on `trackingId` regenerates the ID and retries (3 attempts). The exact production format remains Q-25 (open).
- **Atomicity:** the parcel and its `BOOKED` history row are created in a single MongoDB transaction (`session.withTransaction` — database-design principle 8: production runs on a replica set). If the deployment cannot run transactions (standalone MongoDB, error code 20 / "Transaction numbers are not allowed"), the code falls back to the documented safe alternative: write the parcel first, then the history row; if the history insert fails, **delete the just-created parcel** (compensating delete) so no parcel can exist without its initial `BOOKED` row, then rethrow the original error. Duplicate-key (11000) and validation errors are never mistaken for "transactions unsupported".
- **History row:** `eventType = BOOKED`, `fromStatus = null`, `toStatus = BOOKED`, `branchId = null`, `actorUserId` = the session customer, `actorRole = CUSTOMER`, `requestId` = request correlation id, `occurredAt` = booking time. It is written with `create` (never `bulkWrite`), preserving the model's append-only guarantee.
- **Server-authoritative fields:** `customerId` comes from the session — the request body has no such field; `status`/`paymentStatus` are fixed initial values; the fee is always recomputed by the pricing service (the client never sends a price); the Tracking ID is server-generated. The `.strict()` body schema rejects any attempt to supply these keys.
- **Response:** `201` for a new booking, `200` for an idempotent replay, carrying only the documented summary (id, trackingId, status, payment method/status, fee totals, branch summaries, `estimatedDeliveryDate`, `createdAt`).

### 5.3 Booking sequence

```mermaid
sequenceDiagram
    participant C as Customer
    participant W as Next.js
    participant A as API
    participant F as Fee engine
    participant DB as MongoDB

    C->>W: Fill booking form
    W->>A: POST /api/v1/public/fee-quotes (optional preview)
    A->>F: Calculate
    F-->>A: Fee + rule version
    A-->>W: Quote
    C->>W: Confirm
    W->>A: POST /api/v1/parcels + Idempotency-Key
    A->>A: Validate branches/weight/fields
    A->>F: Recalculate (authoritative)
    A->>DB: Transaction: insert parcel + BOOKED history
    DB-->>A: Parcel
    A-->>W: 201 parcel + trackingId + fee
```

### 5.4 Fee calculation

```
billableKg = max(1, ceil(weightGrams / 1000))
isDhakaToDhaka = originBranch.district == activeRule.dhakaDistrict
                 AND destinationBranch.district == activeRule.dhakaDistrict
base = isDhakaToDhaka ? activeRule.dhakaBaseFeePoisha
                      : activeRule.outsideBaseFeePoisha
extraKg = max(0, billableKg - 1)
deliveryFee = base + extraKg * activeRule.extraKgFeePoisha
```

Examples (assuming the brief's rates):

| Weight | Route | Billable kg | Fee |
|---|---|---|---|
| 0.5 kg | Dhaka → Dhaka | 1 | ৳60 |
| 1 kg | Dhaka → Dhaka | 1 | ৳60 |
| 1.5 kg | Dhaka → Dhaka | 2 | ৳80 |
| 2.5 kg | Dhaka → Dhaka | 3 | ৳100 |
| 1 kg | Dhaka → Sylhet | 1 | ৳120 |
| 2.5 kg | Dhaka → Sylhet | 3 | ৳160 |

Rules:

- Partial kilograms round up.
- The definition of "Dhaka" is an open question; the active rule stores a configurable `dhakaDistrict`.
- The public calculator uses districts; booking uses branch districts.
- The server recalculates on booking. If the price changed since the displayed quote, return `409 PRICE_CHANGED` with the new quote.
- Store the complete pricing snapshot; never recalculate historical fees from current rules.

**Implementation (Stage 8, 2026-12-07):**

- The formula above lives in `api/src/modules/pricing/pricing.service.ts` (`computeDeliveryFee`, a pure function; `quoteFee` adds rule/branch loading). Controllers contain no pricing arithmetic; the frontend has no prices hardcoded — `POST /api/v1/public/fee-quotes` is the single source of a quoted fee (docs/api-design.md §5.1).
- All arithmetic is integer poisha × integer kilograms; money never passes through floating-point operations. `weightGrams` is integer grams; the billable-kg ceiling is derived once, so the exact-1 kg boundary (1000 g → 1 kg) cannot mis-round.
- The formula's hardcoded free allowance `1` is generalised to the rule field `freeWeightKg` (identical for the documented seed value of 1) so the calculator stays rule-driven rather than hardcoded.
- "Dhaka" comparisons read `dhakaDistrict` from the active rule and are case/whitespace-insensitive.
- Branch mode resolves branch → district and rejects missing or non-`ACTIVE` branches with `400 BRANCH_UNAVAILABLE`; only the single active, already-effective rule is used — missing/conflicting/future rules fail `503 CONFIGURATION_ERROR` (§5.7), never a hardcoded fallback.
- Every quote records `pricingRuleId` + `pricingRuleVersion` in its response so booking can snapshot the same rule/version.

### 5.5 Sender and receiver

- Sender defaults from the customer profile but is stored as a per-parcel snapshot.
- Receiver is always entered per parcel.
- Required: name, phone, address line, area, district, division.
- Public tracking uses only area/district; no address line or phone.
- Phone validation and normalisation are server-side.

### 5.6 Same-branch booking

If origin = destination:

- No dispatch/receive-destination steps.
- After `RECEIVED_AT_ORIGIN`, the branch may go directly to `OUT_FOR_DELIVERY`.
- The public journey shows one branch.

### 5.7 Booking failures

| Condition | Response |
|---|---|
| Branch missing/inactive | `400 BRANCH_UNAVAILABLE` |
| Weight invalid/over limit | `400 INVALID_WEIGHT` |
| Missing COD product amount | `400 COD_AMOUNT_REQUIRED` |
| COD amount negative / invalid | `400 INVALID_AMOUNT` |
| Invalid phone/address | `400 VALIDATION_ERROR` |
| No active pricing rule | `503 CONFIGURATION_ERROR` |
| Duplicate idempotency key | Return original parcel (idempotent) |
| Price changed | `409 PRICE_CHANGED` with new quote |

**Implementation status (Stage 9, 2026-12-07):** every row except *Price changed* is now **live** across the two pricing-aware endpoints — the fee-quote endpoint (`POST /api/v1/public/fee-quotes`, Stage 8, `api/tests/pricing.test.ts`) and booking (`POST /api/v1/parcels`, Stage 9, `api/tests/parcel.test.ts`):

- *Branch missing/inactive*, *Weight invalid/over limit*, *No active pricing rule* → live on both endpoints. Booking validates branches itself before quoting, so a simultaneous branch + rule failure returns the branch `400` first.
- *Missing COD product amount*, *COD amount negative/invalid*, *Invalid phone/address*, *Duplicate idempotency key* → live for booking (Stage 9). A duplicate key returns the original parcel with `200` when the payload matches and `409 IDEMPOTENCY_CONFLICT` when it differs (api-design §8.1).
- *Price changed* (`409 PRICE_CHANGED`) → **still pending:** the booking request carries no quote reference (no displayed fee or `pricingRuleVersion` for the server to compare), so a changed price cannot be detected without changing the request contract. Revisit when the booking form passes its displayed quote; until then the server charges the current active rule's fee at booking time.

---

## 6. Workflow: prepaid online payment

### 6.1 Payment state machine

```mermaid
stateDiagram-v2
    [*] --> INITIATED : create attempt
    INITIATED --> PENDING : gateway session created
    INITIATED --> FAILED : session creation/validation failed
    PENDING --> PAID : verified IPN/validation
    PENDING --> FAILED : gateway failure / amount mismatch
    PENDING --> CANCELLED : customer/parcel cancelled before payment
    FAILED --> INITIATED : retry (new attempt)
    CANCELLED --> INITIATED : retry (new attempt)
    PAID --> REFUND_PENDING : paid parcel cancelled
    REFUND_PENDING --> REFUNDED : manual refund confirmed
    PAID --> [*]
    REFUNDED --> [*]
```

### 6.2 Initiation

1. Customer opens an unpaid prepaid parcel.
2. API verifies: owner, `paymentMethod = PREPAID`, parcel not cancelled, `paymentStatus` not `PAID`/`REFUND_*`.
3. Create a new attempt (`attemptNo` increments) for a new idempotency key, including when a prior attempt is pending; retain all prior attempts.
4. Create a payment record with `status = INITIATED`, server-derived `amountPoisha`, unique `idempotencyKey`.
5. Create the SSLCommerz session with:
   - amount = stored amount (converted to BDT decimal exactly);
   - currency = BDT;
   - `tran_id` = our payment/transaction identifier;
   - success/fail/cancel URLs pointing to the web app;
   - IPN URL pointing to the API.
6. Set payment `PENDING` and return the gateway URL.

The customer never submits the amount. The server uses the parcel's fee snapshot.

Attempts older than 24 hours are stale for customer display and reconciliation only. They are not automatically expired or cancelled, and the customer may retry.

### 6.3 Return from gateway

- Success/fail/cancel pages are informational.
- The customer detail page shows the current attempt outcome and may start another attempt.
- A return page must not mark anything paid based on query parameters.
- The server may call the gateway validation API on return as a fallback; it must be idempotent with the IPN.

### 6.4 IPN processing

```mermaid
sequenceDiagram
    participant G as SSLCommerz
    participant A as API
    participant DB as MongoDB
    participant P as Payments service

    G->>A: POST /api/v1/webhooks/sslcommerz/ipn
    A->>A: rate limit + parse
    A->>DB: check finalized providerEventId
    A->>G: validate transaction or query session (server-side)
    G-->>A: validation result
    A->>P: verify amount, currency, tran_id, status
    P->>DB: append verified/sanitised payment_event
    alt valid and parcel unpaid
        P->>DB: transaction: payment PAID + parcel PAID + event PROCESSED
    else already paid
        P->>DB: mark event PROCESSED (idempotent)
    else parcel cancelled
        P->>DB: payment REFUND_PENDING + event PROCESSED
    else mismatch/invalid
        P->>DB: payment FAILED/REVIEW + event ERROR
    end
    A-->>G: 200 acknowledgement
```

Rules:

- Treat callback fields as untrusted; verify transaction data through SSLCommerz's authenticated APIs.
- Match `tran_id` to our payment; verify `amount` and `currency`.
- `providerEventId` is unique; duplicate IPNs are acknowledged without reprocessing.
- If the parcel is already paid, do not create a second successful payment.
- If the parcel was cancelled, do not reactivate it; mark refund-pending and alert admin.
- If the amount is less/more than expected, do not mark paid; record the event and alert.
- Transactionally update payment and parcel, and mark the event processed.
- Return a 2xx acknowledgement for events that are safely handled (including duplicates) so the gateway stops retrying; return 5xx only for transient internal failures.

### 6.5 Failure, abandonment and retry

- Customer closes the page → payment may remain `PENDING`; parcel remains `UNPAID`/`PENDING`; customer can retry.
- Gateway failure → `FAILED`; retry creates a new attempt.
- Session creation failure → `FAILED`; no charge.
- The booking is never deleted because payment failed.
- Expiry policy for stale attempts/bookings is TBD; proposed: show as pending/unpaid and allow retry until cancelled, with reconciliation for very old attempts.

### 6.6 Duplicate and late payments

| Scenario | Behaviour |
|---|---|
| Two initiate requests with same idempotency key | Return same payment attempt/session |
| Two different attempts, both paid | Unique partial index allows one successful; second is flagged/refund-pending, alert admin |
| IPN replayed | Unique event ID; idempotent success |
| Payment succeeds after cancellation | Payment `REFUND_PENDING`; parcel stays `CANCELLED`; admin alerted |
| Payment amount altered | Do not mark paid; event error; admin alert |
| Paid parcel attempts payment again | `409 PAYMENT_ALREADY_COMPLETED` |

---

## 7. Workflow: Cash on Delivery

### 7.1 Booking

- Customer chooses COD and enters the product amount to collect on the sender's behalf (pending client confirmation of this field).
- `totalDuePoisha = deliveryFeePoisha + codProductAmountPoisha`.
- Parcel `paymentStatus = UNPAID` until delivery.
- The delivery charge is paid by the receiver as part of the COD amount.

### 7.2 Collection and delivery

```mermaid
sequenceDiagram
    participant O as Operator
    participant A as API
    participant DB as MongoDB
    participant C as Receiver

    O->>A: POST /operator/parcels/:id/cod-collection { collectedAmountPoisha }
    A->>A: verify destination branch, status OUT_FOR_DELIVERY, COD
    A->>A: verify collected >= totalDuePoisha
    A->>DB: transaction: COD payment PAID + parcel paymentStatus PAID
    DB-->>A: success
    C-->>O: cash handed over
    O->>A: POST /operator/parcels/:id/deliver
    A->>A: require paymentStatus PAID
    A->>DB: transaction: parcel DELIVERED + history DELIVERED
    A-->>O: delivered
```

Rules:

- Collection is a distinct step before delivery confirmation.
- COD collection requires the assigned destination branch and an `OUT_FOR_DELIVERY` COD parcel.
- COD delivery cannot be confirmed until a successful collection is recorded.
- A `PREPAID` parcel must have a gateway-confirmed `PAID` status before delivery; it never requests COD cash.
- An amount below due is rejected.
- Record `amountDuePoisha` and `amountCollectedPoisha`.
- If collected > due, record the excess as change returned; it is not additional revenue.
- One COD payment per parcel; unique partial index and conditional status update.
- The COD payment stores the collecting branch and operator.
- A failed delivery does not create a COD payment.

### 7.3 Reconciliation

- Branch dashboard: COD collected for the branch, today/period.
- Admin dashboard: COD collected system-wide, by branch/date.
- Payment list: each COD collection linked to parcel, branch, operator and time.
- Remittance from branch to HQ and payout of the product amount to the sender are **not specified**; the schema can support a future settlement collection without changing parcels. See open questions.

---

## 8. Workflow: public and customer tracking

### 8.1 Public lookup

1. Visitor enters Tracking ID.
2. API normalises (trim/uppercase), rate-limits, and looks up.
3. API loads the parcel and its history.
4. API maps to a **public projection**:
   - Tracking ID
   - status and human-readable status label
   - booking date, estimated delivery date (if known)
   - origin area/district, destination area/district
   - current branch name/area/district, or "In transit from X to Y"
   - timeline: event type/status, timestamp, branch public info
5. Return `404` for unknown Tracking ID.

Never returned publicly:

- customer/sender/receiver names, phones, emails, street addresses
- operator/staff IDs or names
- payment amounts, statuses, transaction IDs
- internal notes, request IDs, audit metadata

### 8.2 Status labels

| Status | Public label |
|---|---|
| `BOOKED` | Booking confirmed — awaiting drop-off |
| `RECEIVED_AT_ORIGIN` | Received at origin branch |
| `IN_TRANSIT` | In transit to destination branch |
| `RECEIVED_AT_DESTINATION` | Received at destination branch |
| `OUT_FOR_DELIVERY` | Out for delivery |
| `DELIVERY_FAILED` | Delivery attempt failed — will be retried |
| `DELIVERED` | Delivered |
| `CANCELLED` | Cancelled |

### 8.3 Customer timeline

- Owner sees the same timeline plus their own parcel details and payment status.
- Customer does not see staff identities or internal notes.
- History is read-only.

### 8.4 Operator and admin views

- Operator sees full delivery details (receiver phone/address) only for parcels connected to their branch.
- Admin sees all details.
- Neither can edit history.

---

## 9. Workflow: branch-to-branch transfer

### 9.1 Direct transfer (Phase 1)

Cross-branch:

```
BOOKED
  → receive-origin (origin)
  → dispatch (origin → destination)
  → receive-destination (destination)
  → out-for-delivery
  → delivered / failed
```

Same branch:

```
BOOKED
  → receive-origin (origin = destination)
  → out-for-delivery
  → delivered / failed
```

### 9.2 Actor rules

| Step | Who | Branch check |
|---|---|---|
| Receive at origin | Operator | Assigned branch = origin |
| Dispatch | Operator | Assigned branch = origin/current |
| Receive at destination | Operator | Assigned branch = destination |
| Out for delivery | Operator | Assigned branch = destination/current |
| Deliver/fail/retry | Operator | Assigned branch = destination/current |

An operator at any other branch must receive `404` (out of scope) and cannot infer the parcel's existence. Admin can inspect but does not perform these transitions in Phase 1.

### 9.3 Multi-hop

The brief's journey describes origin → destination. It also says parcels are "moved between branches until they reach the receiver", which could imply hubs. Phase 1 assumes direct transfer. The history model already supports `fromBranchId`/`toBranchId`, so a future multi-hop design can add transfer/hub states without rewriting history. This is an open question.

### 9.4 Destination branch unavailable

If a destination branch is deactivated after booking but before dispatch:

- Do not silently dispatch to an inactive branch.
- Block dispatch and require Admin intervention (reassign/cancel) — exact policy TBD.
- The customer is not automatically charged/cancelled.

---

## 10. Workflow: failed delivery and retry

### 10.1 Record failure

Preconditions:

- Operator at destination branch.
- Parcel status `OUT_FOR_DELIVERY`.
- Reason from the approved enum.
- Optional note (private).

Effects:

- `status = DELIVERY_FAILED`
- `deliveryAttempts += 1`
- `lastFailureReason`, `lastFailureAt`
- `currentBranchId = destination`
- History `DELIVERY_FAILED` with reason/attempt number
- No COD payment

### 10.2 Retry

Preconditions:

- Operator at destination branch.
- Parcel status `DELIVERY_FAILED`.
- Branch active.
- Attempt limit (TBD) not exceeded.

Effects:

- `status = OUT_FOR_DELIVERY`
- History `RETRY_SCHEDULED`
- COD remains unpaid

### 10.3 Repeated failure

The brief does not define a maximum. Proposed default: allow retries until Admin cancels/returns the parcel. After a configurable threshold, alert the branch/admin. A return-to-sender workflow is not specified; adding one is a change request.

---

## 11. Workflow: cancellation

### 11.1 Customer cancellation

Preconditions:

- Authenticated owner.
- Parcel status `BOOKED` (not yet received at origin).
- Not already terminal.

Effects:

- `status = CANCELLED`, `cancelledAt`, `cancelledByUserId`, optional reason.
- History `CANCELLED` with actor.
- Payment handling:
  - No payment: nothing else.
  - Payment `PENDING`/`INITIATED`: mark payment `CANCELLED`; if a late IPN succeeds, mark `REFUND_PENDING` instead of reactivating the parcel.
  - Payment `PAID`: parcel `paymentStatus = REFUND_PENDING`; manual refund required.
- Terminal; no further transitions.

### 11.2 Admin cancellation

Preconditions:

- Admin role.
- Status in the allowed admin-cancellation set (TBD). Proposed: `BOOKED`, `RECEIVED_AT_ORIGIN`, `IN_TRANSIT`, `RECEIVED_AT_DESTINATION`, `DELIVERY_FAILED`; not `OUT_FOR_DELIVERY` (to avoid a courier/cash race), `DELIVERED` or `CANCELLED`.
- Reason required.

Effects:

- Same terminal effects and payment handling as above.
- Audit entry recommended.

### 11.3 Decision table

| Actor | Status | Payment state | Allowed? | Result |
|---|---|---|---|---|
| Customer owner | `BOOKED` | No payment | Yes | Cancelled |
| Customer owner | `BOOKED` | Prepaid pending | Yes | Cancelled; attempt cancelled; late payment → refund-pending |
| Customer owner | `BOOKED` | Prepaid paid | Yes | Cancelled; manual refund pending |
| Customer owner | `BOOKED` | COD | Yes | Cancelled |
| Customer owner | `RECEIVED_AT_ORIGIN` or later | Any | No | `409 INVALID_STATE_TRANSITION` |
| Admin | `BOOKED` … `DELIVERY_FAILED` | Any | Proposed yes (list TBD) | Cancelled; refund handling |
| Admin | `OUT_FOR_DELIVERY` | Any | TBD (proposed no) | — |
| Admin | `DELIVERED` / `CANCELLED` | Any | No | Terminal |

### 11.4 Refunds

Automated refunds/invoicing are out of scope. The system records the obligation:

- `payments.status = REFUND_PENDING` for the paid payment.
- Admin payment view shows refund-pending items.
- When the offline refund is completed, an admin marks it `REFUNDED` with a reference (optional admin UI; at minimum a controlled data operation).
- Customer-facing messaging should say the refund is being processed, not that money has been returned.

Refund timing, method and responsibility need client approval.

---

## 12. Workflow: operator management

### 12.1 Create operator

1. Admin submits name, email, phone, branch.
2. Validate branch exists and is `ACTIVE`; email unique.
3. Create user with `role = OPERATOR`, `status = ACTIVE`, `branchId`.
4. Provision a credential via a temporary password or invite/reset link (policy TBD).
5. Force password change on first login (recommended).
6. Audit.

No public operator signup exists.

### 12.2 Change branch

- Admin selects another active branch.
- Update `branchId`; take effect immediately.
- Access is derived from the fresh user record, so the next request sees the new branch.
- Historical tracking/history retains the old actor and branch context.
- Consider revoking sessions on branch change for clarity (recommended, not required).

### 12.3 Suspend / deactivate / reactivate

- Suspend/deactivate: set status, reason, timestamp, actor; delete sessions; immediate block.
- Reactivate: set `ACTIVE`; user can log in again; new session required.
- Suspended users' historical records remain.
- Prevent self-suspension and suspension/deactivation of the last active Admin.

### 12.4 Branch deactivation

- New bookings and operator assignments to the branch are blocked.
- Existing parcels/history are retained.
- The handling of operators assigned to the branch and in-flight parcels is an open question. Proposed: operators remain assigned but cannot perform parcel actions while the branch is inactive; Admin must reassign or resolve parcels. Confirm before implementation.

---

## 13. Workflow: admin dashboard and oversight

### 13.1 Dashboard definitions

Unless otherwise agreed, totals are **all-time**, with optional date-range filters:

| Metric | Definition |
|---|---|
| Customers | Count of users with role `CUSTOMER` (optionally active only; show both) |
| Operators | Count of users with role `OPERATOR` |
| Branches | Count of branches; active/inactive breakdown |
| Parcels | Count of all parcels |
| In transit | Count of parcels with status `IN_TRANSIT` |
| Delivered | Count of parcels with status `DELIVERED` |
| Failed deliveries | Count of parcels with status `DELIVERY_FAILED` (current failures, not historical attempts) |
| Prepaid revenue | Sum of `payments` with kind `PREPAID`, status `PAID`, `paidAt` in range |
| Pending prepaid | Count of parcels with `paymentMethod=PREPAID`, `paymentStatus in [UNPAID, PENDING]`, status not `CANCELLED` |
| COD collected | Sum of `payments` with kind `COD`, status `PAID`, `paidAt` in range |

Additional useful breakdowns:

- Parcels by status and branch.
- COD collected by branch/operator/day.
- Failed deliveries by reason.
- Payments by outcome.

Definitions must be documented in the API/UI so different screens do not disagree. Use Asia/Dhaka for "today"/day grouping; store UTC.

### 13.2 Branch dashboard definitions

| View | Query semantics |
|---|---|
| Awaiting reception | `originBranchId = branch` AND status `BOOKED` |
| At branch now | `currentBranchId = branch` AND status in `[RECEIVED_AT_ORIGIN, RECEIVED_AT_DESTINATION, DELIVERY_FAILED]` |
| Incoming | `destinationBranchId = branch` AND status `IN_TRANSIT` |
| Booked here | `originBranchId = branch` (all statuses; can filter) |
| Destined here | `destinationBranchId = branch` (all statuses; can filter) |
| Ready to send | `originBranchId = branch` AND status `RECEIVED_AT_ORIGIN` |
| Out for delivery | `destinationBranchId = branch` AND status `OUT_FOR_DELIVERY` |
| Delivered | `destinationBranchId = branch` AND status `DELIVERED` |
| Failed | `destinationBranchId = branch` AND status `DELIVERY_FAILED` |
| COD collected | Sum of COD payments `branchId = branch`, status `PAID`, `paidAt` in range |

Views intentionally overlap (e.g., a parcel can be both "booked here" and "at branch now"). The UI labels must make this clear.

### 13.3 Admin parcel oversight

- Search/filter all parcels by Tracking ID, status, customer, branch, date.
- Inspect full parcel, history, payments.
- Cancel only where allowed.
- No editing of history or financial records.

### 13.4 Admin payment monitoring

- List all payments with kind, method, status, amount, parcel, customer, branch/collector, timestamps.
- Filter by outcome/date/branch.
- View gateway identifiers safely (no card data).
- Highlight refund-pending, failed, mismatched or late payments.
- No direct "mark paid" action; confirmation must come from the gateway (except COD collection, which is an operator action with its own rules).

---

## 14. Concurrency and idempotency

| Operation | Race | Control |
|---|---|---|
| Booking double-submit | Two requests create two parcels | Unique `(customerId, clientRequestId)`; return existing |
| Tracking ID collision | Two parcels same ID | Unique index; regenerate on duplicate key |
| Two operators receive same parcel | Both see `BOOKED` | Conditional update on status; one wins; other `409` |
| Dispatch vs cancel | Admin cancels while operator dispatches | Conditional status update in transaction; one wins |
| Two deliveries | Both confirm | Conditional `OUT_FOR_DELIVERY → DELIVERED`; one wins |
| Two COD collections | Duplicate cash record | Unique `(parcelId, kind=COD)` PAID + transaction; duplicate-key maps to conflict |
| Duplicate payment initiation | Two gateway sessions | Unique idempotency key; one attempt per request key |
| Duplicate IPN | Replay | Unique `providerEventId`; idempotent handler |
| Late payment vs cancellation | Payment arrives after cancel | Do not reactivate; `REFUND_PENDING`; alert |
| Fee changes during booking | Quote differs | Server authoritative; `409 PRICE_CHANGED` |
| Branch deactivated mid-flow | Dispatch to inactive branch | Re-check branch active at dispatch; block |
| Operator reassigned | Scope changes | Branch read fresh from DB; history unchanged |
| Customer suspended | Parcel still in transit | Parcel continues operationally; customer access blocked until reactivated |

---

## 15. Edge cases and policy gaps

1. **Origin = destination** — skip dispatch/receive-destination; direct to out-for-delivery.
2. **Destination branch inactive after booking** — block dispatch; admin intervention.
3. **Operator assigned to an inactive branch** — proposed read-only/no parcel actions; TBD.
4. **Customer suspended while parcel in transit** — operator continues; customer can't access.
5. **Payment succeeds after cancellation** — refund-pending; no reactivation.
6. **Payment amount mismatch** — no paid status; alert.
7. **Multiple successful payments** — unique index prevents; second flagged/refund.
8. **COD overpayment** — record collected and due; difference is change.
9. **COD underpayment** — reject collection; delivery remains unavailable.
10. **Repeated delivery failure** — retries until policy; max TBD.
11. **Recipient refuses** — failure reason `RECIPIENT_REFUSED`; retry/return policy TBD.
12. **Wrong address** — failure reason; address correction workflow is not specified.
13. **Lost/damaged parcel** — not specified; admin cancellation/notes; no claims workflow.
14. **Branch code collision** — unique index; admin must choose another.
15. **Tracking ID enumeration** — high entropy + rate limiting; no sequential IDs.
16. **Public tracking after cancellation** — shows cancelled status/timeline; no PII.
17. **Customer changes profile after booking** — parcel sender snapshot unchanged.
18. **Price change after booking** — parcel snapshot unchanged.
19. **Branch rename** — history branch snapshot preserves the old name; current branch display uses current name.
20. **Time zone** — storage UTC; public timestamps display Asia/Dhaka; reporting day boundaries Asia/Dhaka.

---

## 16. Acceptance scenario walkthroughs

### Scenario 1 — Prepaid booking with interrupted payment

1. Nadia registers and books a 2 kg Dhaka → Sylhet prepaid parcel.
2. Server calculates ৳160 (1 kg base ৳120 + 2 extra kg × ৳20), creates parcel + Tracking ID, `UNPAID`.
3. Nadia opens payment; gateway page closes.
4. Parcel remains `BOOKED`, `paymentStatus = PENDING`/`UNPAID`; payment attempt fails/abandoned.
5. Nadia returns, initiates a new attempt, pays.
6. Verified IPN marks payment `PAID` and parcel `PAID`.
7. Only one successful payment exists.

### Scenario 2 — COD delivery

1. Parcel booked COD with product amount ৳1,000 and delivery fee ৳120; total due ৳1,120.
2. Parcel reaches Chattogram; operator marks out for delivery.
3. Receiver pays ৳1,120.
4. Operator submits the amount to the COD collection endpoint; server verifies >= due.
5. Transaction records COD payment `PAID` for ৳1,120 with branch/operator and marks payment status paid.
6. Operator confirms delivery in a separate action; a transaction records `DELIVERED` and tracking history.
7. Admin sees COD collected; branch reconciliation is traceable.

### Scenario 3 — Failed delivery and retry

1. Parcel is out for delivery.
2. Receiver's phone is unreachable.
3. Operator selects `PHONE_UNREACHABLE` and submits failure.
4. Parcel becomes `DELIVERY_FAILED`, attempt count 1, stays at destination branch; no COD payment.
5. Next day operator retries; parcel becomes `OUT_FOR_DELIVERY`; history records retry.

### Scenario 4 — Wrong branch

1. Rajshahi operator tries to update a parcel connected to Dhaka/Chattogram.
2. The branch-scoped query returns no parcel; API returns `404 NOT_FOUND`.
3. No data about the parcel is leaked.

### Scenario 5 — Suspended operator

1. Admin suspends an operator who has left.
2. Status is set, sessions deleted, audit recorded.
3. Operator's existing browser session makes a request; fresh status check rejects it with `403 ACCOUNT_INACTIVE`.
4. Reactivation requires a new login.

### Scenario 6 — Public tracking privacy

1. Visitor enters a Tracking ID.
2. API returns status, area/district, timeline, branch public info.
3. Response contains no name, phone, email, street address, staff identity or payment data.
4. Automated test asserts the forbidden fields are absent.

### Scenario 7 — Admin cancellation of a paid parcel

1. Paid parcel is still `BOOKED`.
2. Admin cancels with a reason.
3. Parcel becomes `CANCELLED`; payment becomes `REFUND_PENDING`.
4. Admin payment view flags it; offline refund is processed and marked `REFUNDED`.
5. Parcel remains terminal; no further changes.
