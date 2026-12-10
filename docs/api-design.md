# ParcelPro — API Design

**Base URL:** `/api/v1` (business API) · `/api/auth` (Better Auth)
**Status:** Proposed for review
**Related:** [System architecture](./system-architecture.md) · [Business workflows](./business-workflows.md) · [Security plan](./security-plan.md)

---

## 1. Conventions

| Topic | Convention |
|---|---|
| Protocol | HTTPS only in shared environments |
| Format | JSON request/response; UTF-8 |
| Base path | `/api/v1` for business endpoints; `/api/auth/*` for Better Auth |
| IDs | Strings in JSON (Mongo ObjectId or Better Auth ID) |
| Dates | ISO 8601 UTC strings, e.g. `2026-12-05T10:15:30.000Z` |
| Money | Integer **poisha**; `1 BDT = 100 poisha`; field names end in `Poisha` |
| Weight | Integer **grams**; field names end in `Grams` |
| Enums | Uppercase strings; documented below |
| Pagination | `page` (1-based), `limit` (default 20, max 100); `meta` in response |
| Sorting | `sort` allow-list per endpoint, e.g. `-createdAt` |
| Filtering | Explicit query parameters; no raw Mongo operators |
| Body limit | 1 MB for JSON; multipart limits set per upload endpoint |
| Auth | First-party HttpOnly session cookie (Better Auth) |
| CSRF | Same-origin deployment + `SameSite` cookie + Better Auth origin checks; add CSRF token if cross-origin |
| Versioning | Additive changes within v1; breaking changes require v2 |
| Request tracing | `X-Request-Id` accepted/generated; returned as `requestId` |

### 1.1 Success envelope

```json
{
  "success": true,
  "data": {},
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 42,
    "totalPages": 3
  },
  "requestId": "req_01J..."
}
```

`meta` appears only for collections. `data` may be `null` for actions with no payload.

### 1.2 Error envelope

```json
{
  "success": false,
  "error": {
    "code": "INVALID_STATE_TRANSITION",
    "message": "This parcel cannot be dispatched from its current status.",
    "details": [
      { "field": "status", "message": "Expected RECEIVED_AT_ORIGIN" }
    ]
  },
  "requestId": "req_01J..."
}
```

- `message` is safe to show to a user.
- `details` is optional and must not contain secrets or internal stack traces.
- No endpoint returns a raw Mongoose error, gateway payload or stack trace.

### 1.3 HTTP status usage

| Status | Use |
|---|---|
| 200 | Successful read/action |
| 201 | Resource created (booking, payment attempt, branch/operator) |
| 204 | No content (avoid for JSON APIs; prefer 200 with `data: null`) |
| 400 | Validation/business input error |
| 401 | Not authenticated |
| 403 | Authenticated but forbidden/inactive |
| 404 | Not found or deliberately hidden by scope |
| 409 | Conflict: duplicate, invalid state transition, amount mismatch, price change |
| 422 | Reserved for semantic validation if the team prefers it; this plan uses 400/409 consistently |
| 429 | Rate limited |
| 500 | Unexpected server error |
| 502 | Payment gateway/upstream failure |
| 503 | Configuration/service unavailable |

---

### 1.4 Domain model foundation (Stage 7, 2026-12-07)

No parcel, payment or booking **endpoints** exist yet — Stage 7 delivered the database foundation only (booking APIs are explicitly out of scope for that stage). The registered surface is: system health, Better Auth (`/api/auth/*`), `GET/PATCH /api/v1/me`, `/api/v1/admin/users*`, `GET /api/v1/public/branches[/:branchCode]`, and — since Stage 8 — `POST /api/v1/public/fee-quotes` (the read-only delivery-fee calculator, §5.1).

What the future endpoints in §3.3–§3.5 are built on, now implemented:

- Mongoose models for `parcels`, `tracking_histories`, `payments`, `payment_events` and `pricing_rules` with the full index plan, enums and cross-field validation — documented in [database-design.md §11.4](./database-design.md#114-parcel-domain-models--implementation-status-2026-12-07-stage-7).
- Machine-readable enums are exported from `api/src/constants/index.ts` (`PARCEL_STATUSES`, `PAYMENT_STATUSES`, `DELIVERY_FAILURE_REASONS`, …) so controllers and Zod schemas share one source of truth with the models.
- Two-layer validation (§1 convention): Zod parses every request body/query/param; Mongoose independently rejects invalid writes from any code path (including scripts).
- Tracking history and gateway events are append-only at the model level; payment uniqueness (one successful payment per parcel/kind) is guaranteed by a partial unique index, so duplicate-payment protection does not depend on application checks.

The endpoint contracts in §5.2 (book a parcel), §5.6 (initiate payment) and §5.10 (operator actions) remain **designs only** until their phases are implemented.

---

## 2. Authentication endpoints (Better Auth)

Better Auth owns these routes. Exact names can vary slightly by version; verify against the installed version and document the final paths.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/auth/sign-up/email` | Public | Customer email/password sign-up |
| POST | `/api/auth/sign-in/email` | Public | Email/password sign-in |
| POST | `/api/auth/sign-in/social` | Public | Google sign-in |
| GET | `/api/auth/callback/google` | Public | Google OAuth callback (library-managed) |
| POST | `/api/auth/sign-out` | Session | Sign out and revoke current session |
| POST | `/api/auth/forget-password` | Public | Request password reset email |
| POST | `/api/auth/reset-password` | Public (token) | Set new password; revoke sessions |
| POST | `/api/auth/verify-email` | Public (token) | Verify email if enabled |
| GET | `/api/auth/get-session` | Session | Current session/user for the client |

Rules:

- Public sign-up always creates `CUSTOMER`. Role/status/branch fields are server-owned and must not be accepted from the client.
- Auth endpoints are excluded from the `/api/v1` envelope; they return Better Auth's shapes. The web client uses the Better Auth client library.
- Apply Better Auth's rate limiting to sign-in, sign-up and password reset.
- Password reset responses are generic to prevent account enumeration.
- Suspended/deactivated users are rejected by the application after session resolution, and their sessions are revoked on status change.

---

## 3. Endpoint catalogue

### 3.1 System

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/health` | Public | Liveness; no sensitive data |
| GET | `/health/ready` | Public (restricted) | DB connectivity/readiness; minimal detail |
| GET | `/api/v1/health` | Public | API status, database status, environment, timestamp; no system details |

### 3.2 Public

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/v1/public/branches` | Public | Active branches; search/filter by name, code, area, district, division; paginated |
| GET | `/api/v1/public/branches/:branchCode` | Public | Active branch detail by code |
| GET | `/api/v1/public/coverage` | Public | Division/district coverage summary and active branch count (optional, useful for landing page) |
| POST | `/api/v1/public/fee-quotes` | Public | Calculate delivery fee by districts or branch IDs + weight |
| GET | `/api/v1/public/track/:trackingId` | Public | Public tracking projection; rate-limited |

### 3.3 Customer

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/v1/me` | Customer | Own profile |
| PATCH | `/api/v1/me` | Customer | Update name/phone/image URL (not role/status/email) |
| POST | `/api/v1/me/avatar` | Customer | Upload/update profile picture (multipart or presigned flow) |
| GET | `/api/v1/parcels` | Customer | Own parcels; filter by status/date/search; paginated |
| GET | `/api/v1/parcels/dashboard` | Customer | Summary counts + recent bookings (Stage 18) |
| POST | `/api/v1/parcels` | Customer | Book a parcel; requires `Idempotency-Key` |
| GET | `/api/v1/parcels/:id` | Customer (owner) | Own parcel detail |
| GET | `/api/v1/parcels/:id/tracking` | Customer (owner) | Own parcel timeline |
| POST | `/api/v1/parcels/:id/cancel` | Customer (owner) | Cancel while `BOOKED` |
| POST | `/api/v1/parcels/:id/payments` | Customer (owner) | Initiate/retry prepaid payment; requires `Idempotency-Key` |
| GET | `/api/v1/payments/:id` | Customer (owner) | Own payment status/detail |

**Stage 13:** prepaid initiation/status and SSLCommerz callbacks are implemented. The per-parcel payment history and customer-wide payment history routes are not part of this stage.

### 3.4 Operator

All operator routes derive the branch from the session user; the client never supplies a scope branch.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/v1/operator/dashboard` | Operator | Branch counts and COD collected |
| GET | `/api/v1/operator/parcels` | Operator | Branch-scoped list; `view=at_branch\|incoming\|booked_here\|destined_here\|awaiting_reception\|out_for_delivery\|failed`; filters/pagination |
| GET | `/api/v1/operator/parcels/:id` | Operator (branch) | Full operational detail, including receiver contact for delivery |
| POST | `/api/v1/operator/parcels/:id/receive-origin` | Operator (origin) | `BOOKED → RECEIVED_AT_ORIGIN` |
| POST | `/api/v1/operator/parcels/:id/dispatch` | Operator (origin/current) | `RECEIVED_AT_ORIGIN → IN_TRANSIT` |
| POST | `/api/v1/operator/parcels/:id/receive-destination` | Operator (destination) | `IN_TRANSIT → RECEIVED_AT_DESTINATION` |
| POST | `/api/v1/operator/parcels/:id/out-for-delivery` | Operator (destination/current) | `RECEIVED_AT_ORIGIN` (same branch) or `RECEIVED_AT_DESTINATION → OUT_FOR_DELIVERY` |
| POST | `/api/v1/operator/parcels/:id/cod-collection` | Operator (destination) | Record COD cash collection before delivery |
| POST | `/api/v1/operator/parcels/:id/deliver` | Operator (destination) | `OUT_FOR_DELIVERY → DELIVERED`; payment must already be `PAID` |
| POST | `/api/v1/operator/parcels/:id/fail` | Operator (destination) | `OUT_FOR_DELIVERY → DELIVERY_FAILED`; reason required |
| POST | `/api/v1/operator/parcels/:id/retry` | Operator (destination) | `DELIVERY_FAILED → OUT_FOR_DELIVERY` |
| GET | `/api/v1/operator/payments/cod` | Operator | Optional branch COD collection list/summary; useful for reconciliation |

### 3.5 Admin

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/v1/admin/dashboard` | Admin | Totals and breakdowns; optional `from`/`to` |
| GET | `/api/v1/admin/branches` | Admin | All branches, including inactive |
| POST | `/api/v1/admin/branches` | Admin | Create branch |
| GET | `/api/v1/admin/branches/:id` | Admin | Branch detail |
| PATCH | `/api/v1/admin/branches/:id` | Admin | Edit branch |
| PATCH | `/api/v1/admin/branches/:id/status` | Admin | Activate/inactivate |
| GET | `/api/v1/admin/operators` | Admin | List/filter operators |
| POST | `/api/v1/admin/operators` | Admin | Create operator and assign one active branch |
| PATCH | `/api/v1/admin/operators/:id` | Admin | Change branch and/or status |
| GET | `/api/v1/admin/users` | Admin | Search/filter all users by role/status |
| GET | `/api/v1/admin/users/:id` | Admin | User detail (safe fields) |
| PATCH | `/api/v1/admin/users/:id/status` | Admin | Suspend/deactivate/reactivate |
| GET | `/api/v1/admin/parcels` | Admin | All parcels; search/filter/paginate |
| GET | `/api/v1/admin/parcels/:id` | Admin | Full parcel, timeline, payments |
| POST | `/api/v1/admin/parcels/:id/cancel` | Admin | Cancel where allowed; reason required |
| GET | `/api/v1/admin/payments` | Admin | All payments; filter kind/status/branch/date |
| GET | `/api/v1/admin/payments/:id` | Admin | Payment detail and events summary |
| POST | `/api/v1/admin/admins` | Admin | Provision an additional admin account (restricted) |
| PATCH | `/api/v1/admin/payments/:id/refund` | Admin | Optional: mark manual refund completed |
| GET | `/api/v1/admin/pricing-rules` | Admin | View pricing rules |
| POST | `/api/v1/admin/pricing-rules` | Admin (optional) | Create/activate a new version |
| GET | `/api/v1/admin/audit-logs` | Admin (optional) | Sensitive action audit |
| GET | `/api/v1/admin/reports/analytics` | Admin | Reporting KPIs and chart series for a date range |
| GET | `/api/v1/admin/reports/parcels` | Admin | Parcel report; filter/search/sort/paginate |
| GET | `/api/v1/admin/reports/parcels/export` | Admin | Parcel report as streamed CSV (active filters applied) |
| GET | `/api/v1/admin/reports/branches` | Admin | Branch performance for a date range |
| GET | `/api/v1/admin/reports/branches/export` | Admin | Branch report as streamed CSV |
| GET | `/api/v1/admin/reports/payments` | Admin | Payment & COD report with summary; filter/search/paginate |
| GET | `/api/v1/admin/reports/payments/export` | Admin | Payment report as streamed CSV |

**Stage 14 implementation note:** everything in this table is live except four rows that remain deferred — `POST /admin/parcels/:id/cancel` (admin-cancel rule still open, Q-11), `PATCH /admin/payments/:id/refund` (refund rules undefined), and the `pricing-rules` / `audit-logs` pairs (no audit-log collection exists; status changes persist `statusChangedByUserId`/`statusReason`/`statusChangedAt` on the record instead). All implemented admin routes are guarded at the router level with `requireAuthenticated` + `requireRole(ADMIN)` and validate every query/body through zod `.strict()` schemas.

**Stage 15 implementation note:** the seven `reports` rows are live under a single `/api/v1/admin/reports` router that mounts router-level `requireAuthenticated` + `requireRole(ADMIN)` — every endpoint, including the three CSV exports, rejects non-admin sessions with `403 FORBIDDEN`. Contracts are in §5.17.

### 3.6 Webhooks

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/v1/webhooks/sslcommerz/ipn` | Public, gateway-verified | Server-to-server payment notification; idempotent |
| POST | `/api/v1/webhooks/sslcommerz/success` | Public, gateway-verified | Verify success and redirect to the customer parcel |
| POST | `/api/v1/webhooks/sslcommerz/fail` | Public, gateway-verified | Verify failure and redirect to the customer parcel |
| POST | `/api/v1/webhooks/sslcommerz/cancel` | Public, gateway-verified | Verify cancellation and redirect to the customer parcel |

Webhook security is described in [security-plan.md](./security-plan.md). Callbacks are public by necessity, but callback fields alone never establish payment success.

---

## 4. Authorization matrix

| Endpoint group | Visitor | Customer | Operator | Admin | Scope rule |
|---|---|---|---|---|---|
| Public branches/fee/track | ✅ | ✅ | ✅ | ✅ | Active/public data only |
| Auth sign-up/sign-in/reset | ✅ | — | — | — | Staff cannot self-provision |
| `/me` | — | ✅ | ✅ | ✅ | Self only |
| Booking (`POST /parcels`) | — | ✅ | — | — | Customer only |
| Customer parcels/payments | — | ✅ | — | — | `customerId = session user` |
| Operator dashboard/lists/actions | — | — | ✅ | — | Branch from user; action-specific status |
| Admin dashboard/branches/operators/users | — | — | — | ✅ | System-wide |
| Admin parcel oversight | — | — | — | ✅ | System-wide read; cancel rules |
| Admin payments | — | — | — | ✅ | System-wide read; manual refund only |
| Pricing rules | — | — | — | ✅ | System-wide; optional UI |
| Audit logs | — | — | — | ✅ | System-wide; optional |

**Important:** Admin is not an operator in Phase 1. Admin can inspect and cancel; normal parcel transitions require an operator at the relevant branch.

---

## 5. Detailed endpoint contracts

### 5.1 Fee quote

`POST /api/v1/public/fee-quotes`

Request (districts — for the public calculator):

```json
{
  "originDistrict": "Dhaka",
  "destinationDistrict": "Sylhet",
  "weightGrams": 2500
}
```

Alternative (branch IDs — for a booking preview):

```json
{
  "originBranchId": "65f1...",
  "destinationBranchId": "65f2...",
  "weightGrams": 2500
}
```

Rules:

- Provide either both districts or both branch IDs, not a mix.
- Branches must exist; for a public quote by branch, only active branches are accepted.
- `weightGrams` is a positive integer within the active rule's max.
- Do not accept a client-supplied price.

Response:

```json
{
  "success": true,
  "data": {
    "origin": { "district": "Dhaka" },
    "destination": { "district": "Sylhet" },
    "weightGrams": 2500,
    "billableWeightKg": 3,
    "isDhakaToDhaka": false,
    "baseFeePoisha": 12000,
    "extraKg": 2,
    "extraKgFeePoisha": 2000,
    "extraFeePoisha": 4000,
    "deliveryFeePoisha": 16000,
    "currency": "BDT",
    "pricingRuleVersion": 1
  },
  "requestId": "req_..."
}
```

**Implemented (Stage 8, 2026-12-07).** The endpoint is live and read-only — it never creates a parcel, payment or history row. Implementation: `api/src/modules/pricing/` (`pricing.route.ts` → `pricing.validation.ts` → thin `pricing.controller.ts` → `pricing.service.ts`), so all pricing logic lives in the service, never in the controller.

Notes on the implementation:

- **Response addition:** `data.pricingRuleId` (String of the rule `_id`) is returned alongside `pricingRuleVersion`, so callers can record exactly which rule/version produced a quote (the parcel `pricing` snapshot stores both at booking).
- **Error mapping** (all through the standard envelope):

  | Condition | Response |
  |---|---|
  | Missing/non-integer/unknown field, both input modes mixed, unpaired origin/destination, client-supplied price (`.strict()`) | `400 VALIDATION_ERROR` with per-field details |
  | `weightGrams < 1`, fractional at the service layer, or `> activeRule.maxWeightGrams` | `400 INVALID_WEIGHT` |
  | Branch missing or not `ACTIVE` | `400 BRANCH_UNAVAILABLE` (field names the offending side) |
  | No active rule, conflicting active rules, or rule not yet `effectiveFrom <= now` | `503 CONFIGURATION_ERROR` — never a silent fallback to hardcoded prices |

- **Weight bounds:** Zod enforces integer type at the route; the service enforces the business range (positive, within the active rule's max) so direct service callers get identical behaviour.
- **District comparison** is case/whitespace-insensitive, and "Dhaka" is read from the active rule's `dhakaDistrict` — never hardcoded (Q-01/Q-02 remain open for the district taxonomy).
- **Contract tests:** `api/tests/pricing.test.ts` covers the §5.4 example table, both input modes, all error rows above (DB-free via injected repository fakes) plus route-boundary HTTP tests.

### 5.2 Book a parcel

`POST /api/v1/parcels`

Headers:

```
Idempotency-Key: 7c9e2f4a-...
```

Request:

```json
{
  "originBranchId": "65f1...",
  "destinationBranchId": "65f2...",
  "sender": {
    "name": "Nadia Rahman",
    "phone": "01712345678",
    "addressLine": "House 12, Road 3, Motijheel",
    "area": "Motijheel",
    "district": "Dhaka",
    "division": "Dhaka"
  },
  "receiver": {
    "name": "Imran Ahmed",
    "phone": "01812345678",
    "addressLine": "House 5, Zindabazar",
    "area": "Zindabazar",
    "district": "Sylhet",
    "division": "Sylhet"
  },
  "weightGrams": 2500,
  "declaredValuePoisha": 500000,
  "category": "DOCUMENT",
  "description": "Documents",
  "deliveryInstructions": "Call before delivery",
  "paymentMethod": "COD",
  "codProductAmountPoisha": 100000
}
```

Rules:

- `sender`/`receiver` phone normalised and validated; text trimmed, no HTML.
- `description` 1–500 chars.
- `weightGrams` > 0 and <= active rule max.
- `category` optional; must be in the approved list when supplied (Q-41).
- `declaredValuePoisha` optional; non-negative and within the approved cap (Q-44).
- `deliveryInstructions` optional; max 500 chars; never public.
- COD: `codProductAmountPoisha` required and >= 0.
- Prepaid: `codProductAmountPoisha` must be 0/omitted.
- Branches active.
- Server recalculates the fee; client amount is not accepted.
- Duplicate `Idempotency-Key` returns the original parcel (200/201) without creating a new one.

Response `201`:

```json
{
  "success": true,
  "data": {
    "id": "65f3...",
    "trackingId": "BEC-7K2M-9QX4-TP3N",
    "status": "BOOKED",
    "paymentMethod": "COD",
    "paymentStatus": "UNPAID",
    "deliveryFeePoisha": 16000,
    "codProductAmountPoisha": 100000,
    "totalDuePoisha": 116000,
    "originBranch": {
      "id": "65f1...",
      "code": "DHK-01",
      "name": "Motijheel Branch",
      "area": "Motijheel",
      "district": "Dhaka"
    },
    "destinationBranch": {
      "id": "65f2...",
      "code": "SYL-01",
      "name": "Zindabazar Branch",
      "area": "Zindabazar",
      "district": "Sylhet"
    },
    "estimatedDeliveryDate": null,
    "createdAt": "2026-12-05T10:15:30.000Z"
  },
  "requestId": "req_..."
}
```

For prepaid, `paymentStatus` is `UNPAID` and the client initiates payment separately.

**Implementation (Stage 9, 2026-12-07):**

- **Live** at `POST /api/v1/parcels`, guarded by `requireAuth` → `requireActiveUser` → `requireRole(CUSTOMER)` → `validate({ body: createParcelSchema })`. The body schema is `.strict()`, so every undocumented key — including `customerId`, `status`/`parcelStatus`, `paymentStatus`, `trackingId`, `deliveryCharge`, `deliveryFeePoisha`, `totalDuePoisha` — is rejected with `400 VALIDATION_ERROR`. The service input type carries no `customerId` field at all, so mass assignment of server-owned fields is impossible by construction.
- **`Idempotency-Key` is required** (UUID; checked before the body — missing/invalid → `400 VALIDATION_ERROR`, field `Idempotency-Key`). It becomes `parcels.clientRequestId`, unique per customer: an identical repeat returns the original parcel with **200** (new bookings return **201**); the same key with a **different payload** returns `409 IDEMPOTENCY_CONFLICT`. The payload fingerprint is a SHA-256 of the validated body in canonical key order, stored on the parcel (§8.1).
- **Processing order** (each condition maps to its own row of business-workflows §5.7): idempotency fast path → origin/destination branch existence and `ACTIVE` → fee calculation through the pricing service (`weightGrams` must be a positive integer within the active rule's `maxWeightGrams`, else `400 INVALID_WEIGHT`; no active rule → `503 CONFIGURATION_ERROR`) → COD amount rules (`400 COD_AMOUNT_REQUIRED` / `400 INVALID_AMOUNT`) → persist. Branch validation runs before the quote because the quote takes the branches' districts; simultaneous failures therefore resolve branch-first (400 before 503).
- **Validation:** phones normalised to `+8801XXXXXXXXX` at the route; free text trimmed and rejected if it contains HTML tags; `weightGrams` and all poisha amounts integers (fractional → `VALIDATION_ERROR`); `declaredValuePoisha` integer ≥ 0.
- **Open decisions honoured, not invented:** `category` is accepted as free text (2–50 chars) until Q-41 defines the taxonomy; `declaredValuePoisha` has no upper cap until Q-44.
- **Tracking ID** is server-generated only — `PP-` + 12 uppercase hex characters (48 bits of entropy per attempt; matches `TRACKING_ID_REGEX`, i.e. uppercase alphanumeric groups separated by hyphens, 6–64 chars). Uniqueness is enforced by the database unique index; a collision regenerates and retries (3 attempts, then `500 INTERNAL_ERROR`). The exact production format is Q-25 (open); the `BEC-7K2M-…` example above is illustrative.
- **Initial state** is fixed server-side: `status = BOOKED`, `paymentStatus = UNPAID`, `currentBranchId = null`, `version = 0`, `codProductAmountPoisha = 0` for prepaid, `totalDuePoisha = deliveryFeePoisha + codProductAmountPoisha`. The `pricing` snapshot stores `ruleId`, `ruleVersion` and every fee input from the quote. The parcel and its `BOOKED` history row are written in **one MongoDB transaction**; a deployment without transactions (standalone MongoDB) uses the documented sequential fallback with a compensating delete (business-workflows §5.2).
- **Response** contains only the documented fields above — no `customerId`, `clientRequestId`, `clientRequestHash`, `pricing` snapshot, `version` or operator identities.
- **Not yet enforced: `409 PRICE_CHANGED`.** The request contract carries no quote reference (no displayed fee or `pricingRuleVersion` for the server to compare), so a changed price cannot be detected; revisit when the booking form passes its displayed quote (business-workflows §5.4/§5.7). Until then the server simply charges the current active rule's fee at booking time.

### 5.3 Customer parcel list

`GET /api/v1/parcels?status=IN_TRANSIT&search=BEC-&from=2026-12-01&to=2026-12-31&page=1&limit=20&sort=-createdAt`

- Only the session customer's parcels.
- `search` matches Tracking ID/receiver name/description using an allow-listed query.
- Date filters are inclusive start, exclusive end (document precisely).
- Sort allow-list: `createdAt`, `statusUpdatedAt`, `trackingId`.
- Response includes summary rows, not full history.

**Implementation (Stage 9, 2026-12-07):** live with pagination (`page` ≥ 1, `limit` 1–100, defaults 1/20) and `status` filtering (parcel-status enum); `meta` = `{ page, limit, total, totalPages }`, rows sorted `-createdAt`, always scoped to the session customer. `search`, `from`, `to` and `sort` are **not implemented yet** and — like any unknown query parameter — are rejected with `400 VALIDATION_ERROR` by the strict query schema rather than silently ignored (§8.3).

### 5.4 Customer parcel detail and timeline

`GET /api/v1/parcels/:id`

- Owner only.
- Returns full parcel, fee breakdown, payment summary, branch summary.
- Does not expose internal operator identities.

`GET /api/v1/parcels/:id/tracking`

- Owner only.
- Returns ordered timeline with event/status/time/branch public info; no internal notes or `locationText`.

**Implementation (Stage 9, 2026-12-07):** `GET /api/v1/parcels/:id` is live — owner only, scoped by the session customer, so another customer's parcel is indistinguishable from a missing one (`404 NOT_FOUND`, never `403`; no existence leak). It returns the documented detail set (parties with normalised phones, weight and billable weight, fee breakdown, `pricing` snapshot with `ruleId`/`ruleVersion`, branch summaries, operational counters and cancellation fields) and omits `clientRequestId`, `clientRequestHash`, `customerId` and `cancelledByUserId`.

**Implementation (Stage 11, 2026-12-07):** `GET /api/v1/parcels/:id/tracking` is live — same guard and param validation as the detail route; ownership is established first, so a foreign, malformed or unknown id resolves exactly like the detail route (`401` unauthenticated, `403` non-customer, `400` malformed, `404` otherwise) before any history row is read. Response: `{ parcelId, trackingId, status, items[] }`, each item `{ sequence, eventType, status, occurredAt, branch, failureReason }` sorted oldest first (`occurredAt` ascending, `_id` as tiebreaker). Timestamps are UTC ISO 8601 — clients render Asia/Dhaka. The projection excludes `actorUserId`, `actorRole`, `requestId`, `attemptNo`, `locationText` and the internal `note` (§5.4 "no internal notes"); `failureReason` is a customer-relevant enum shown for failed deliveries. A parcel with no history rows returns `items: []` — the UI shows an empty state and never fabricates events.

### 5.5 Cancel booking

`POST /api/v1/parcels/:id/cancel`

Request:

```json
{ "reason": "Changed my mind" }
```

- Customer owner only; status must be `BOOKED`.
- If paid, payment becomes `REFUND_PENDING`; parcel becomes `CANCELLED`.
- Duplicate cancellation on an already cancelled parcel returns `409` (or idempotent success if the team prefers; document the choice). Recommended: `409 INVALID_STATE_TRANSITION`.
- Response returns the cancelled parcel summary and payment status.

### 5.6 Initiate prepaid payment

`POST /api/v1/parcels/:id/payments`

Headers:

```
Idempotency-Key: 0e1d...
```

Request: `{}` (amount is server-derived). Optionally `{ "provider": "SSLCOMMERZ" }` if more providers are added later.

Rules:

- Owner only.
- Parcel `paymentMethod = PREPAID`.
- Parcel not cancelled.
- `paymentStatus` not `PAID`/`REFUND_*`.
- A new request key creates a new attempt even if an earlier attempt is still pending; the prior attempt is retained.
- Attempts older than 24 hours are shown as stale for display/reconciliation only; they are not automatically expired or cancelled.
- Server uses stored `deliveryFeePoisha`.

Response `201`:

```json
{
  "success": true,
  "data": {
    "paymentId": "65f4...",
    "status": "PENDING",
    "amountPoisha": 16000,
    "currency": "BDT",
    "attemptNo": 1,
    "gatewayUrl": "https://sandbox.sslcommerz.com/..."
  },
  "requestId": "req_..."
}
```

On already paid:

```json
{
  "success": false,
  "error": {
    "code": "PAYMENT_ALREADY_COMPLETED",
    "message": "This parcel has already been paid."
  },
  "requestId": "req_..."
}
```

### 5.7 Payment status and gateway callbacks

`GET /api/v1/payments/:id`

- Owner (or Admin) only.
- Returns safe fields: status, amount, currency, kind, method, paidAt, failureReason, refund status.
- Never returns raw gateway payload, card data or secrets.
- Parcel detail returns the owner's latest prepaid attempt summary. A browser redirect never changes payment state.

SSLCommerz posts success, failure and cancellation returns to:

- `POST /api/v1/webhooks/sslcommerz/success`
- `POST /api/v1/webhooks/sslcommerz/fail`
- `POST /api/v1/webhooks/sslcommerz/cancel`
- `POST /api/v1/webhooks/sslcommerz/ipn`

The backend validates successful attempts with SSLCommerz's server-side validation API. Unsuccessful returns are checked against the authenticated session query. It matches merchant transaction ID, exact BDT amount, currency and payment attempt before applying a result. Callbacks are idempotent; only safe state summaries are returned to the customer.

### 5.8 Operator dashboard

`GET /api/v1/operator/dashboard?from=2026-12-05&to=2026-12-06`

```json
{
  "success": true,
  "data": {
    "branch": { "id": "65f1...", "code": "DHK-01", "name": "Motijheel Branch" },
    "counts": {
      "awaitingReception": 6,
      "atBranchNow": 14,
      "incoming": 3,
      "readyToSend": 8,
      "outForDelivery": 5,
      "delivered": 120,
      "failed": 2,
      "codCollectedPoisha": 4560000
    },
    "period": { "from": "2026-12-05", "to": "2026-12-06", "timezone": "Asia/Dhaka" }
  },
  "requestId": "req_..."
}
```

- Branch derived from session.
- Counts follow the definitions in [business-workflows.md](./business-workflows.md#132-branch-dashboard-definitions).
- Date range semantics documented; default today in Asia/Dhaka.

### 5.9 Operator parcel list

`GET /api/v1/operator/parcels?view=incoming&search=&page=1&limit=20&sort=createdAt:desc`

Allowed `view`:

- `at_branch`
- `incoming`
- `booked_here`
- `destined_here`
- `awaiting_reception`
- `out_for_delivery`
- `failed`

The last three are the Stage 12 workflow queues (business-workflows §13.2 /
§3): awaiting reception = `originBranchId = branch` AND `BOOKED`, out for
delivery = `destinationBranchId = branch` AND `OUT_FOR_DELIVERY`, failed =
`destinationBranchId = branch` AND `DELIVERY_FAILED`.

Other parameters:

- `search` — literal, case-insensitive tracking-ID substring.
- `status` — optional status refinement on top of the view.
- `page` (≥1), `limit` (1–50, default 20), `sort` — one of
  `createdAt:desc|createdAt:asc|trackingId:asc|trackingId:desc`.

Each row carries a server-computed `availableActions` array (the transitions
this operator may run on that row right now) — the client renders buttons
from it and never decides eligibility itself.

The query always includes the operator's branch constraint. Invalid view → `400 VALIDATION_ERROR`.

### 5.10 Operator actions

All action endpoints return the updated parcel summary and the created tracking event summary. The amount of detail is controlled by role.

#### Receive at origin

`POST /api/v1/operator/parcels/:id/receive-origin`

- Body: `{}` or optional `{ "note": "..." }`.
- Requires `BOOKED`; operator branch = origin.
- Sets `RECEIVED_AT_ORIGIN`, `currentBranchId = origin`.

#### Dispatch

`POST /api/v1/operator/parcels/:id/dispatch`

- Body: `{}` or optional `{ "note": "..." }`.
- Requires `RECEIVED_AT_ORIGIN`; operator branch = origin/current; origin != destination.
- Sets `IN_TRANSIT`, `currentBranchId = null`.

#### Receive at destination

`POST /api/v1/operator/parcels/:id/receive-destination`

- Body: `{}`.
- Requires `IN_TRANSIT`; operator branch = destination.
- Sets `RECEIVED_AT_DESTINATION`, `currentBranchId = destination`.

#### Out for delivery

`POST /api/v1/operator/parcels/:id/out-for-delivery`

- Body: `{}`.
- Requires `RECEIVED_AT_DESTINATION`, or `RECEIVED_AT_ORIGIN` when origin = destination.
- Sets `OUT_FOR_DELIVERY`.

#### Record COD collection

`POST /api/v1/operator/parcels/:id/cod-collection`

```json
{ "collectedAmountPoisha": 116000 }
```

- Requires a COD parcel `OUT_FOR_DELIVERY`; operator branch must be its destination.
- The amount due is the server-stored `totalDuePoisha`; the client cannot change it.
- Collected amount must be an integer and `>= amount due`; excess is recorded as change.
- Creates one immutable COD cash payment and marks payment status `PAID`. Duplicate collection returns `409 PAYMENT_ALREADY_COMPLETED`.

#### Confirm delivery

`POST /api/v1/operator/parcels/:id/deliver`

- Requires `OUT_FOR_DELIVERY`; operator branch = destination.
- Requires `paymentStatus = PAID` for both payment methods; a COD payment must therefore be recorded first.
- Marks the parcel `DELIVERED` and writes the tracking event atomically.

#### Record failure

`POST /api/v1/operator/parcels/:id/fail`

```json
{
  "reason": "PHONE_UNREACHABLE",
  "note": "Called three times; no answer."
}
```

- Requires `OUT_FOR_DELIVERY`.
- `reason` enum required; `note` optional/private.
- Increments attempts; sets `DELIVERY_FAILED`; no payment.

#### Retry

`POST /api/v1/operator/parcels/:id/retry`

- Requires `DELIVERY_FAILED`.
- Sets `OUT_FOR_DELIVERY`; records `RETRY_SCHEDULED`.

### 5.11 Admin dashboard

`GET /api/v1/admin/dashboard?from=2026-12-01&to=2026-12-31` — implemented.

- `from`/`to` are **optional** Asia/Dhaka calendar dates (`YYYY-MM-DD`), independent of each other; both omitted = all time. `from > to` → `400 VALIDATION_ERROR`. The effective range is echoed as `period`.
- Admin-only (`requireAuthenticated` + `requireRole(ADMIN)`), aggregates via `aggregate`/`countDocuments` — no full-collection scans in the request path.

```json
{
  "success": true,
  "data": {
    "period": { "from": "2026-12-01", "to": "2026-12-31", "timezone": "Asia/Dhaka" },
    "totals": {
      "customers": 1240,
      "operators": 38,
      "branches": 12,
      "activeBranches": 10,
      "parcels": 8234,
      "inTransit": 94,
      "delivered": 7010,
      "failedDeliveries": 21,
      "successfulPrepaidPayments": 512,
      "prepaidRevenuePoisha": 4820000,
      "codCollectedPoisha": 21840000,
      "pendingPrepaid": 37,
      "failedPayments": 18
    },
    "breakdowns": {
      "parcelsByStatus": [ { "status": "CREATED", "count": 0 } ],
      "paymentsByOutcome": [ { "status": "PAID", "count": 12, "amountPoisha": 150000 } ],
      "codByBranch": [ { "branch": { "id": "...", "name": "...", "branchCode": "..." }, "count": 4, "amountPoisha": 60000 } ],
      "failedByReason": [ { "reason": "NOBODY_HOME", "count": 3 } ]
    }
  },
  "requestId": "req_..."
}
```

Metric semantics (must match business-workflow doc):

| Metric | Scope | Source timestamp |
|---|---|---|
| `customers`, `operators`, `branches`, `activeBranches` | **Point-in-time, all-time** | current account/branch status |
| `parcels`, `inTransit`, `delivered`, `failedDeliveries` | Parcel booked in period (`createdAt`) | status is *current* status of those parcels |
| `parcelsByStatus` | Same parcel set as `parcels`, zero-filled across all 8 statuses | current status |
| `prepaidRevenuePoisha`, `codCollectedPoisha` | Settled in period | `paidAt` (prepaid), `collectedAt` (COD) |
| `successfulPrepaidPayments` | Settled in period | `paidAt` |
| `pendingPrepaid` | Attempts in period | `initiatedAt`, status `INITIATED` or `PENDING` |
| `failedPayments` | Attempts in period | `failedAt` |
| `paymentsByOutcome`, `codByBranch`, `failedByReason` | Same period rules as above | — |

`failedByReason` counts parcels currently in `DELIVERY_FAILED`; a null reason is bucketed as `unspecified`. All money values are poisha (integers).

### 5.12 Admin user status

`PATCH /api/v1/admin/users/:id/status`

```json
{
  "status": "SUSPENDED",
  "reason": "Left the company"
}
```

Rules:

- Admin only.
- `status` in `SUSPENDED | DEACTIVATED | ACTIVE`.
- Reason required for suspend/deactivate.
- Cannot suspend/deactivate self or the last active Admin (`409 LAST_ADMIN_PROTECTED`).
- On suspend/deactivate: revoke sessions immediately; audit.
- Response returns safe user summary.

### 5.13 Admin operator create/update

`POST /api/v1/admin/operators`

```json
{
  "name": "Rafiq Hasan",
  "email": "rafiq@example.com",
  "phone": "01712345678",
  "branchId": "65f1..."
}
```

- Branch must exist and be active.
- Role is forced to `OPERATOR`.
- Credential provisioning flow (temporary password vs invite) is an open question.
- Response must not include a password hash or token.
- `PATCH /api/v1/admin/operators/:id` accepts `branchId` and/or `status`; validate active branch and last-admin safety not applicable (operators only).

### 5.14 Admin cancel parcel

`POST /api/v1/admin/parcels/:id/cancel`

```json
{ "reason": "Customer requested cancellation after drop-off" }
```

- Admin only; allowed status list TBD.
- Reason required.
- Paid payments → `REFUND_PENDING`.
- Writes history with actor admin.
- Terminal afterwards.

### 5.15 Admin payments

`GET /api/v1/admin/payments?kind=COD&method=CASH&status=PAID&branchId=...&from=2026-12-01&to=2026-12-09&page=1&limit=20` — implemented (read-only).

- Returns safe payment rows including parcel Tracking ID, customer summary, branch/collector, amount, status and timestamps. No card data, no `sessionKey`/`validationId`/gateway secrets.
- `kind` (`PREPAID`/`COD`), `method` (`SSLCOMMERZ`/`CASH`), `status` (7 payment statuses), `branchId` and `from`/`to` (Asia/Dhaka, `from <= to` else `400`) are all optional; `page`/`limit` capped (`limit <= 100`), unknown sort/filter values rejected.
- `meta` carries `page`, `limit`, `total`, `totalPages` **and** `period: {from, to}` echoing the effective range.
- `GET /api/v1/admin/payments/:id` returns `{ payment, events }` — the event list exposes provider, event type, signature validity, processing status/result/error and timestamps, never the raw gateway payload.

**Read-only by design:** there are no create/update/refund endpoints under `/admin/payments`. Payments are gateway-owned; success is only ever established by gateway verification, and no admin action can mark a payment successful.

### 5.16 SSLCommerz callbacks

`POST /api/v1/webhooks/sslcommerz/ipn`

- Public endpoint; callback fields are not trusted as proof of payment.
- The backend verifies transactions through SSLCommerz's authenticated validation/session-query APIs.
- Accepts gateway payload.
- Returns `200` with a minimal acknowledgement for handled/duplicate events; `5xx` only for transient failures so the gateway can retry.
- Does not use the normal auth cookie.
- Does not return sensitive details.

### 5.17 Admin reports & analytics

Stage 15 reporting endpoints, all under `/api/v1/admin/reports` with router-level `requireAuthenticated` + `requireRole(ADMIN)`, strict zod query validation (`from`/`to` are optional Asia/Dhaka `YYYY-MM-DD` calendar dates; `from > to` → `400 VALIDATION_ERROR`), and MongoDB aggregation/index-backed queries (no full-collection scans, no N+1). Every response echoes the effective range as `meta.period` so cards, charts and CSV exports reconcile to the same window.

| Endpoint | Purpose |
|---|---|
| `GET /analytics?from&to` | KPI cards + chart series (see below) |
| `GET /parcels?from&to&status&paymentMethod&paymentStatus&originBranchId&destinationBranchId&search&sort&page&limit` | Parcel report rows + summary |
| `GET /parcels/export` | Same filters (no `page`/`limit`), streamed CSV |
| `GET /branches?from&to&branchId` | Branch performance rows |
| `GET /branches/export` | Same filters, streamed CSV |
| `GET /payments?from&to&kind&method&status&branchId&search&page&limit` | Payment & COD rows + summary |
| `GET /payments/export` | Same filters (no `page`/`limit`), streamed CSV |

Notes:

- `parcels` `sort` is whitelisted (`createdAt:desc|asc`, `trackingId:asc|desc`, default `createdAt:desc`); `limit <= 100`; `search` matches tracking ID (parcels) or transaction/bank/refund references (payments), max 120 chars. Unknown filter values are rejected, not ignored.
- Export endpoints stream CSV in 200-row cursor batches (never the full dataset in memory), respond `text/csv` + `Content-Disposition` + `Cache-Control: no-store` + `X-Content-Type-Options: nosniff`, and honour the exact same filters as the list endpoint so the CSV and the on-screen table always agree.
- Every CSV cell beginning with `=`, `+`, `-`, `@`, tab or CR is prefixed with `'` (OWASP formula-injection guard) before quoting/escaping; money is integer poisha rendered as `xx.xx`, timestamps as `YYYY-MM-DD HH:mm:ss +06:00`. Exports contain report fields only — no internal actor IDs, auth data or gateway secrets.

**Metric definitions (Stage 15; `payments` period semantics follow §5.11 / business-workflows §13.1):**

| Metric | Definition |
|---|---|
| `parcelsBooked / delivered / failedDelivery / cancelled / inTransit` | Parcels created in period, bucketed by **current** status (same rule as §5.11 `parcelsByStatus`) |
| `deliveryChargesPoisha` | Sum of `deliveryFeePoisha` over parcels created in period |
| `successfulPrepaidPayments`, `prepaidRevenuePoisha` | `kind=PREPAID`, `status=PAID`, `paidAt` in period |
| `codCollectedPoisha` | `kind=COD`, `status=PAID`, `paidAt` in period |
| `pendingPrepaid` / `failedPayments` | Attempts in period by `initiatedAt` (`INITIATED`/`PENDING`) / `failedAt` (`FAILED`) |
| `deliverySuccessRate` | `delivered / (delivered + failedDelivery) × 100`, rounded to 0.1; `null` when the denominator is 0 (never shown as 0 %) |
| Branch `received` | Tracking history `RECEIVED_AT_ORIGIN`/`RECEIVED_AT_DESTINATION` events in period, attributed to the event's branch |
| Branch `dispatched` | `DISPATCHED` events, attributed to `fromBranchId ?? branchId` (the branch the parcel left) |
| Branch `delivered` / `failedDeliveries` | `DELIVERED` / `DELIVERY_FAILED` events attributed to the event's `branchId` |
| Branch `currentlyAtBranch` | Point-in-time custody: parcels with `currentBranchId` = branch and a physically-present status (`RECEIVED_AT_ORIGIN`, `RECEIVED_AT_DESTINATION`, `DELIVERY_FAILED`) — not date-range dependent |
| Branch `deliverySuccessRate` | Per-branch `delivered / (delivered + failedDeliveries)` over event history in period, rounded to 0.1; `null` when no outcomes |

Branch metrics are derived from actual parcel + tracking-history records only (no inferred attribution), so a parcel is never counted at a branch it never visited. Payment attempts are keyed on their outcome timestamp and matched once, so retried attempts never double-count and failed attempts are never counted as collected money.

### 5.18 Admin account provisioning

`POST /api/v1/admin/admins` — implemented (existed since the auth stage; documented here in Stage 16).

```json
{ "name": "Second Admin", "email": "admin2@example.com", "password": "…" }
```

- Admin only (`requireAuthenticated` + `requireRole(ADMIN)`); customers, operators and anonymous callers are rejected (`401`/`403`).
- Strict body: `name` 2–100, valid email (lowercased), password 8–128, optional BD phone/employee ID; unknown fields rejected.
- Provisions through the same server-side path as operator provisioning: role is forced to `ADMIN`, `branchId` is always `null`, `emailVerified` is server-set. Response is the safe admin DTO — never a password hash, token, or the submitted password.
- Exists for operational convenience (second admin, break-glass account); there is no self-service staff signup anywhere (AUTH-06/RBAC-13), and no role-change endpoint.

### 5.19 Customer dashboard summary

`GET /api/v1/parcels/dashboard` — implemented in Stage 18.

- Customer only (`requireAuthenticated` + `requireRole(CUSTOMER)`); no query parameters. Owner-scoped by construction: both reads are keyed on the session user id, so another customer's parcels are never counted or listed.
- One aggregation (`$match` on `customerId` → `$group` by `status`, served by the `{ customerId: 1, createdAt: -1 }` index) plus one bounded `find` (newest 5) — no full scans and no parcel documents fetched just to count them.

```json
{
  "summary": { "total": 8, "pending": 3, "inTransit": 3, "delivered": 1 },
  "recent": [ "ParcelSummaryRow (§5.3), newest first, max 5" ]
}
```

Status grouping — one bucket per documented status, decided server-side (`Record<ParcelStatus, …>` so a new workflow status forces an explicit decision):

| Card | Statuses |
|---|---|
| `total` | every status, including `CANCELLED` and `DELIVERY_FAILED` |
| `pending` | `BOOKED`, `RECEIVED_AT_ORIGIN`, `DELIVERY_FAILED` (awaiting its retry — T7) |
| `inTransit` | `IN_TRANSIT`, `RECEIVED_AT_DESTINATION`, `OUT_FOR_DELIVERY` |
| `delivered` | `DELIVERED` |

`CANCELLED` contributes to `total` only, so a cancelled or failed booking can never inflate a card it no longer belongs to. `recent` rows are the documented `ParcelSummaryRow` of §5.3.

### 5.20 Public tracking projection

`GET /api/v1/public/track/:trackingId` — implemented in Stage 18 (catalogue §3.2).

- **No authentication** — the high-entropy Tracking ID is the bearer secret (security-plan §6). Input is trimmed and uppercased to the stored convention (6–64 chars, uppercase alphanumeric groups separated by hyphens; exact format is Q-25, open): malformed → `400 VALIDATION_ERROR`, unknown → `404 NOT_FOUND`.
- **Dedicated allow-list DTO — never the raw parcel document** (security-plan §6.1): sender/receiver names, phones, street addresses, customer/actor ids, payment fields, internal `note`/`locationText`, `failureReason` and request ids are excluded, and the Mongo query selects only the projected columns.
- `Cache-Control: no-store` (§6.3); rate-limited per IP by `publicTrackingLimiter` (30/min in production, 2000/min in tests) on top of the global `/api/v1` limiter.

```json
{
  "trackingId": "PP-…",
  "status": "OUT_FOR_DELIVERY",
  "bookedAt": "2026-12-01T06:30:00.000Z",
  "estimatedDeliveryDate": "2026-12-05T00:00:00.000Z",
  "origin": { "area": "Dhanmondi", "district": "Dhaka" },
  "destination": { "area": "Agrabad", "district": "Chattogram" },
  "currentBranch": { "name": "Agrabad Hub", "area": "Agrabad", "district": "Chattogram" },
  "history": [
    { "sequence": 1, "eventType": "BOOKED", "status": "BOOKED",
      "occurredAt": "2026-12-01T06:30:00.000Z", "branch": null }
  ]
}
```

- `origin`, `destination` and `currentBranch` are `null` when unknown; `estimatedDeliveryDate` is present only when the booking has one; `history` is chronological (oldest first, `occurredAt` then `_id`), may be empty, and each event carries only `eventType`/`status`/timestamp/branch public info.

---

## 6. Validation summary

| Area | Rules |
|---|---|
| IDs | Valid ObjectId/string; invalid → `400 INVALID_ID` |
| Email | Format, lowercase; uniqueness handled by auth |
| Phone | BD format, normalised to `+8801XXXXXXXXX` |
| Password | Better Auth policy; minimum length/complexity documented |
| Name | 2–100 chars, trimmed |
| Address | 5–300 chars; area 2–100; district/division enum |
| Weight | Positive integer grams, <= active max |
| Money | Non-negative integer poisha; no floats/strings |
| Tracking ID | Uppercase format `^BEC-[A-Z0-9-]{8,20}$` (adjust to final format) |
| Branch code | Uppercase `^[A-Z0-9-]{2,20}$` |
| Parcel status | Enum; transitions only via actions |
| Failure reason | Enum; required for failure |
| Payment amount | Server-derived; COD collected >= due |
| Date filters | ISO date/date-time; from <= to; max range documented |
| Pagination | `page >= 1`, `1 <= limit <= 100` |
| Unknown fields | Rejected or stripped consistently (prefer reject for sensitive endpoints) |

---

## 7. Error codes

| Code | HTTP | Meaning |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Invalid/missing input |
| `INVALID_ID` | 400 | Malformed resource ID |
| `INVALID_WEIGHT` | 400 | Weight out of range |
| `COD_AMOUNT_REQUIRED` | 400 | COD booking missing product amount |
| `COD_AMOUNT_SHORT` | 400 | Collected cash below amount due |
| `INVALID_AMOUNT` | 400 | COD/prepaid amount invalid (negative COD, amount on prepaid) |
| `BRANCH_UNAVAILABLE` | 400 | Branch missing/inactive |
| `PAYLOAD_TOO_LARGE` | 413 | Request body exceeds the configured limit |
| `UNAUTHENTICATED` | 401 | No valid session |
| `ACCOUNT_INACTIVE` | 403 | Suspended/deactivated |
| `FORBIDDEN` | 403 | Role/action not allowed |
| `NOT_FOUND` | 404 | Missing or out-of-scope resource |
| `CONFLICT` | 409 | Unique/duplicate conflict |
| `INVALID_STATE_TRANSITION` | 409 | Parcel/payment not in required state |
| `PRICE_CHANGED` | 409 | Quote no longer matches active rule |
| `PAYMENT_ALREADY_COMPLETED` | 409 | Parcel already paid/COD collected |
| `PAYMENT_AMOUNT_MISMATCH` | 409 | Gateway amount/currency mismatch |
| `IDEMPOTENCY_CONFLICT` | 409 | Same key used with a different payload |
| `LAST_ADMIN_PROTECTED` | 409 | Prevent lockout |
| `RATE_LIMITED` | 429 | Too many requests |
| `CONFIGURATION_ERROR` | 503 | Missing active pricing rule/system config |
| `SERVICE_UNAVAILABLE` | 503 | Dependency (database/upstream) not ready |
| `GATEWAY_ERROR` | 502 | Payment provider failure |
| `INTERNAL_ERROR` | 500 | Unexpected error |

---

## 8. Idempotency, pagination and filtering

### 8.1 Idempotency

- `POST /api/v1/parcels` and `POST /api/v1/parcels/:id/payments` require `Idempotency-Key`.
- The key is stored with the operation result. Repeating the same key + same payload returns the original result; same key + different payload returns `409 IDEMPOTENCY_CONFLICT`.
- Keys are scoped to the authenticated user and endpoint.
- Webhooks use provider event IDs, not client idempotency keys.
- A database unique index backs the application check.

**Implementation status (Stage 9):** booking (`POST /api/v1/parcels`) enforces all of the above except the webhook bullet — required UUID header, key stored as `parcels.clientRequestId` with a database unique index on `(customerId, clientRequestId)`, keys scoped to the session customer, and a payload fingerprint (SHA-256 of the validated body in canonical key order, stored as `parcels.clientRequestHash`) that turns same-key/different-payload into `409 IDEMPOTENCY_CONFLICT`, including when a concurrent insert race is lost. Replaying an identical payload returns the original parcel with **200**. Payment endpoints reuse the same pattern when they land.

### 8.2 Pagination

- `page` default 1; `limit` default 20, max 100.
- `meta.total` and `meta.totalPages` are returned for admin/customer lists.
- For very large audit/payment event lists, cursor pagination may be added later; Phase 1 page/limit is sufficient.

### 8.3 Filtering and sorting

- Allow-list filters per endpoint; reject unknown filters with `400`.
- Date filters use ISO strings; define inclusive/exclusive semantics in the OpenAPI description and consistently in code.
- Sort allow-list; default `-createdAt` for most lists.
- Search fields documented; no unindexed full-collection regex on every request.

---

## 9. Frontend integration notes

- Use the Better Auth client with `baseURL` set to the public origin; production uses same-origin `/api`.
- A shared `apiFetch` wrapper:
  - sends `credentials: "include"`;
  - parses the success/error envelope;
  - attaches a request ID for support;
  - maps `401` to sign-in and `403 ACCOUNT_INACTIVE` to a clear suspension screen;
  - never trusts hidden UI for authorization.
- Next.js server components that fetch private data must forward the incoming cookies to the API; alternatively fetch client-side after hydration. Do not call the API with an admin/service secret from the browser.
- Route guards in Next.js are UX only; Express is authoritative.
- Forms use client-side validation for UX and Zod/server validation for truth.
- Money helpers: format poisha to `৳` with two decimals or whole taka as appropriate; never use floating-point arithmetic for totals.
- Weight helpers: display kg from grams; convert user input carefully (e.g., `2.5 kg → 2500 g`).
- Payment return redirects to the parcel detail page, which displays the server-confirmed latest attempt; return query parameters are never treated as proof of payment.
- Operator UI should be mobile-friendly, with large tap targets and a clear current-status/action panel.
- Admin tables should support server-side pagination/filtering; do not load all parcels.

---

## 10. API documentation and contract management

- Maintain an OpenAPI 3 document (`openapi.yaml`) once endpoints stabilise; generate it from Zod schemas if practical, otherwise keep it hand-written and reviewed.
- Every endpoint must state: auth policy, role, scope, request schema, response schema, error codes and rate limit.
- Add contract tests for critical endpoints: fee quote, booking, public tracking, transitions, payment initiation, IPN, admin status.
- Version the contract with the code; breaking changes require `/api/v2` and a migration note.
- Provide example requests/responses for the client demo and frontend development.

---

## 11. API open questions

- Better Auth final route names/collection mapping and staff Google policy (Q-14/Q-15).
- Exact admin cancellation statuses (Q-11).
- COD product amount field and validation (Q-05).
- Payment attempt expiry and retry window (Q-13).
- Public fee quote input: district vs branch, and the definition of Dhaka (Q-01/Q-02).
- Search fields for customer/admin lists and whether receiver phone search is required (Q-30).
- Reporting date range semantics and time zone (Q-18).
- Whether Admin may perform operational transitions (currently no).
- Refund endpoint/UI scope (Q-11).
