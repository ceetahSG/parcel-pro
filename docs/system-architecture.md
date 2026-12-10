# ParcelPro — System Architecture

**Style:** Modular monolith, REST API, separate Next.js client
**Status:** Proposed for review
**Related:** [Database design](./database-design.md) · [API design](./api-design.md) · [Security plan](./security-plan.md)

---

## 1. Architecture goals

1. Keep the system understandable by a small team.
2. Make the server the single authority for authentication, authorization, pricing, state transitions and payment confirmation.
3. Support the client's current scale (~500 parcels/day, ~10 branches) and growth to 25+ branches without a rewrite.
4. Avoid premature microservices, message queues and distributed transactions.
5. Make security-sensitive flows (branch scope, suspension, payment confirmation, public tracking) explicit and testable.
6. Keep the frontend free of business rules that the backend cannot enforce.

### 1.1 Recommended shape

- **Next.js App Router** — public site, customer portal, operator portal, admin portal. Server components for initial data where useful; client components for interactive forms and dashboards. UI primitives come from **shadcn/ui** (copied into `client/src/components/ui/`) styled with Tailwind CSS tokens (see [requirements-analysis.md §7.1](./requirements-analysis.md#71-frontend-ui-stack-decision-recorded-2026-12-07)).
- **Express + TypeScript API** — all business logic, REST endpoints, Better Auth handler, payment webhooks.
- **MongoDB** — single primary datastore; replica set for transactions.
- **Better Auth** — runs inside the Express API, using the same MongoDB.
- **SSLCommerz** — hosted payment page and server-to-server IPN.
- **Object storage** — profile images (provider TBD).
- **Email provider** — password reset and staff invitations.
- **Map provider** — optional branch map (Should).

No Redis, queue, search cluster or separate auth service is required for Phase 1. Add them only when a measured need appears.

---

## 2. System context

```mermaid
flowchart LR
    Visitor["Visitor"]
    Customer["Customer"]
    Operator["Branch Operator"]
    Admin["Admin"]

    Web["Next.js App Router<br/>public + customer + operator + admin UI"]
    API["Express + TypeScript API<br/>REST /api/v1 + Better Auth /api/auth"]
    DB[("MongoDB<br/>replica set")]
    Gateway["SSLCommerz<br/>hosted payment page"]
    Storage["Image storage<br/>Cloudinary or S3"]
    Mail["Email provider"]
    Map["Map provider<br/>(optional)"]

    Visitor --> Web
    Customer --> Web
    Operator --> Web
    Admin --> Web

    Web -->|HTTPS, same origin /api| API
    API --> DB
    API -->|create payment session| Gateway
    Gateway -->|server-to-server IPN| API
    API --> Storage
    API --> Mail
    Web --> Map
```

---

## 3. Container and code structure

```mermaid
flowchart TB
    subgraph Browser
        UI["Next.js pages/components<br/>shadcn/ui + Tailwind"]
    end

    subgraph WebServer["Next.js server"]
        RSC["Server components / route handlers"]
        Proxy["/api/* rewrite or reverse proxy"]
    end

    subgraph ApiServer["Express API"]
        MW["Middleware<br/>requestId · logging · CORS · helmet · rate limit"]
        Auth["Better Auth handler<br/>/api/auth/*"]
        Guard["Auth + role + status + branch scope"]
        Modules["Domain modules<br/>branch · parcel · tracking · payment · pricing · admin · user"]
        Services["Services<br/>state machine · fee engine · payment confirmation"]
        Errors["Global error handler + response envelope"]
    end

    DB[("MongoDB")]
    Gateway["SSLCommerz"]
    Mail["Email"]
    Storage["Image storage"]

    UI --> RSC
    UI --> Proxy
    Proxy --> MW
    RSC -->|server-side fetch| MW
    MW --> Auth
    MW --> Guard
    Guard --> Modules
    Modules --> Services
    Services --> DB
    Auth --> DB
    Services --> Gateway
    Services --> Mail
    Services --> Storage
    Modules --> Errors
```

### 3.1 API module layout

A suggested structure (not code):

```
api/src/
  config/            env validation, database, auth, logger
  middlewares/       requestId, requestLogger, auth, requireRole, requireActive,
                     branchScope, validate, rateLimit, notFound, globalErrorHandler
  modules/
    auth/            Better Auth configuration and setup
    user/            profile, admin user management
    branch/          public + admin branch operations
    pricing/         fee engine, pricing rules
    parcel/          booking, customer queries, state machine
    tracking/        history append + public projection
    payment/         prepaid initiation, IPN, COD collection, admin views
    operator/        branch dashboard and branch-scoped parcel actions
    admin/           dashboards, oversight, reports
  utils/             errors, response envelope, logger
  constants/         error codes, API version
  types/             shared type declarations
  routes/            route registration
  app.ts / server.ts
```

The Next.js App Router application lives in `client/` at the repository root. In development it proxies `/api/*` to Express so the browser sees one origin; in production the reverse proxy routes `/api/*` to the API. The UI component layer is **shadcn/ui**: shared primitives live in `client/src/components/ui/`, feature components in `client/src/components/<feature>/`, and design tokens in `client/src/app/globals.css`.

Principles:

- **Controllers are thin.** Parse validated input, call a service, return the envelope.
- **Services own business rules.** State transitions, fee calculation, payment confirmation and scope checks live here, not in controllers or Mongoose hooks.
- **Models own persistence shape.** Enums, required fields, indexes and immutability constraints.
- **No generic repository abstraction.** It adds indirection without benefit at this size. Use focused query functions in services.
- **Shared validation schemas** live beside the module. If the web app needs generated types later, add a small shared package or generate from OpenAPI; do not duplicate runtime business logic.

### 3.2 Request lifecycle

```mermaid
sequenceDiagram
    participant B as Browser
    participant N as Next.js
    participant A as Express API
    participant BA as Better Auth
    participant M as MongoDB

    B->>N: GET /customer/parcels
    N-->>B: HTML / RSC payload (session-aware shell)
    B->>A: GET /api/v1/parcels (session cookie)
    A->>A: requestId, logging, rate limit
    A->>BA: getSession(headers)
    BA->>M: session lookup
    BA-->>A: session + user
    A->>M: fresh user status check (if not included)
    A->>A: requireActive + role + ownership scope
    A->>M: indexed query with projection
    A-->>B: { success, data, meta, requestId }
```

The server must never rely on the Next.js UI to hide a page as an authorization control. Next.js route guards improve UX; Express enforces the rule.

---

## 4. Authentication architecture

### 4.1 Placement decision

**Better Auth runs inside the Express API**, mounted at `/api/auth/*`, ahead of JSON body parsing if the library requires the raw request stream.

Why:

- The API already owns authorization and branch scope; keeping identity there avoids a second authority.
- Express guards can call `auth.api.getSession({ headers })` directly.
- The web app uses the Better Auth client against the same public origin.
- Fewer moving parts than running auth in Next.js and introspecting sessions from Express.

Trade-off: Better Auth is commonly shown in Next.js. Running it in Express requires careful mounting, cookie/origin configuration and testing. This is a contained, one-time integration risk and is preferable to duplicating auth logic across two runtimes.

### 4.2 Public origin and cookies

Production should serve both apps from **one origin**:

- `/` and app pages → Next.js
- `/api/*` → Express (including `/api/auth/*`)

This avoids cross-site cookie problems (`SameSite=None`), CORS credential complexity and OAuth redirect mismatches. A reverse proxy (Caddy/Nginx) or a platform rewrite is sufficient.

Development options:

- Preferred: Next.js rewrites `/api/:path*` to the local Express server, so the browser sees one origin.
- Alternative: direct cross-origin with `credentials: "include"`, explicit CORS allow-list and, if needed, `SameSite=None; Secure` (requires HTTPS; awkward locally).

If the team deploys web and API on different sites, use a shared parent domain (e.g. `app.example.com` and `api.example.com`) with a deliberate cookie-domain configuration, or keep the same-origin proxy. Do not use wildcard CORS with credentials.

### 4.3 Login and session flow

```mermaid
sequenceDiagram
    participant U as User
    participant W as Next.js
    participant A as Express API
    participant BA as Better Auth
    participant DB as MongoDB

    U->>W: Submit email/password or Google
    W->>A: POST /api/auth/sign-in/...
    A->>BA: Better Auth handler
    BA->>DB: verify credential / OAuth account
    BA->>DB: create session
    BA-->>A: session + Set-Cookie (HttpOnly, Secure, SameSite)
    A-->>W: response
    W-->>U: signed-in UI
    U->>A: GET /api/v1/parcels (cookie)
    A->>BA: getSession(headers)
    BA->>DB: session + user
    A->>DB: fresh status/role/branch check
    A-->>U: data
```

Session rules:

- Cookie: `HttpOnly`, `Secure` in production, `SameSite=Lax` for same-origin, scoped to the app domain, with a sensible expiry.
- Session records are stored in MongoDB; the API is stateless and horizontally scalable.
- **Immediate suspension:** on suspend/deactivate, update `users.status`, delete that user's sessions, and reject every authenticated request whose fresh user status is not `ACTIVE`. Do not rely solely on a cached session payload. Disable or tightly bound Better Auth's cookie cache if it would serve stale status/role data.
- Password reset revokes existing sessions.
- Logout revokes the current session.

### 4.4 Authentication policy

| Actor | Sign-up | Sign-in methods | Notes |
|---|---|---|---|
| Customer | Public email/password or Google | Email/password, Google | Role forced to `CUSTOMER`; Google profile data cannot set role/status |
| Operator | No public sign-up | Email/password (staff account created by Admin) | Google access policy is an open question; role always loaded from DB |
| Admin | No public sign-up; first Admin seeded | Email/password | First Admin created by one-time setup, not by an API exposed to the public |

- Better Auth `additionalFields` for `role`, `status` and `branchId` must be `input: false` (or equivalent) so clients cannot submit them.
- A public sign-up handler must explicitly overwrite role/status/branch, even if a client sends them.
- Google sign-in creates a customer only when new. Existing staff accounts are matched by verified email; a policy is needed for linking and for a staff email that already exists as a customer.
- Email verification policy is an open question. The architecture supports it; enabling it for customers is a product decision.

---

## 5. Authorization and RBAC

### 5.1 Guard pipeline

```mermaid
flowchart TD
    R[Incoming request] --> P{Public route?}
    P -- Yes --> RL[Rate limit + validate] --> H[Handler]
    P -- No --> S[Resolve session]
    S --> V{Session valid?}
    V -- No --> E401[401 UNAUTHENTICATED]
    V -- Yes --> U[Load fresh user]
    U --> A{status ACTIVE?}
    A -- No --> E403[403 ACCOUNT_INACTIVE + clear session]
    A -- Yes --> RO{Role allowed?}
    RO -- No --> E403b[403 FORBIDDEN]
    RO -- Yes --> BS{Resource in scope?}
    BS -- No --> E404[404 NOT_FOUND]
    BS -- Yes --> H
    H --> OK[Response envelope]
```

Design choices:

- **Deny by default.** Every route declares its access policy. A route without a policy is a bug.
- **Role from database, not token or request.** The role is read from the fresh user record.
- **Branch from database, not request.** Operators cannot supply a branch ID to widen scope.
- **Resource scoping in the query.** For customer/operator reads, add ownership/branch predicates to the query rather than fetch-then-check. Out-of-scope resources return `404` to avoid confirming existence.
- **Server-side state checks.** Role alone is not enough: the parcel must be in the right status and branch for the action.

### 5.2 Role capability matrix

| Capability | Visitor | Customer | Operator | Admin |
|---|---|---|---|---|
| View active branches / coverage | ✅ | ✅ | ✅ | ✅ |
| Fee quote | ✅ | ✅ | ✅ | ✅ |
| Public tracking | ✅ | ✅ | ✅ | ✅ |
| Register / sign in | ✅ | — | Staff only | Staff only |
| Own profile | — | ✅ | ✅ (read/limited update) | ✅ (read/limited update) |
| Book parcel | — | ✅ | — | — |
| View own parcels / payments | — | ✅ | — | — |
| Cancel own `BOOKED` parcel | — | ✅ | — | — |
| Pay own prepaid parcel | — | ✅ | — | — |
| Branch dashboard / branch parcel views | — | — | ✅ own branch | ✅ all |
| Receive / dispatch / deliver / fail / retry | — | — | ✅ own branch | — |
| Record COD | — | — | ✅ own branch | — |
| Admin dashboard / totals | — | — | — | ✅ |
| Branch management | — | — | — | ✅ |
| Operator management | — | — | — | ✅ |
| User management / suspension | — | — | — | ✅ |
| All parcels / all payments | — | — | — | ✅ |
| Admin cancellation | — | — | — | ✅ |
| Pricing rule management | — | — | — | ✅ (optional UI) |
| Audit logs | — | — | — | ✅ (if implemented) |

Admin does **not** perform normal parcel handling transitions in Phase 1; Admin has oversight and cancellation. If the client wants Admin to act as an operator, that is a scope change.

### 5.3 Branch scope

An operator may access a parcel only when their assigned branch is one of:

- `originBranchId`
- `destinationBranchId`
- `currentBranchId`

This supports the brief's views: booked here, destined here, at branch now, incoming. The query is always constrained by the operator's branch from the database.

Action-level rules:

| Action | Required branch | Required status | Additional checks |
|---|---|---|---|
| Receive at origin | `originBranchId` | `BOOKED` | Branch active; parcel not cancelled |
| Dispatch to destination | `originBranchId` (or current custody) | `RECEIVED_AT_ORIGIN` | `origin != destination`; destination active; no same-branch dispatch |
| Receive at destination | `destinationBranchId` | `IN_TRANSIT` | Branch active |
| Out for delivery | `destinationBranchId` / current | `RECEIVED_AT_DESTINATION` or `DELIVERY_FAILED` (via retry action) | Same-branch flow allowed after origin receive |
| Confirm delivery | `destinationBranchId` | `OUT_FOR_DELIVERY` | If COD, collection >= due; one COD payment |
| Record failure | `destinationBranchId` | `OUT_FOR_DELIVERY` | Reason mandatory |
| Retry | `destinationBranchId` | `DELIVERY_FAILED` | Attempt policy TBD |
| Admin cancel | none | Allowed status list TBD | Admin role; reason/audit |
| Customer cancel | owner only | `BOOKED` | Prepaid refund handling |

The exact status list for admin cancellation is an open question. The state machine in [business-workflows.md](./business-workflows.md) is authoritative.

### 5.4 Customer isolation

- Customer parcel queries always include `customerId = session.user.id`.
- Customer payment queries always include `customerId = session.user.id`.
- Customer cancellation and payment initiation reload the parcel, verify ownership and status, and then apply a conditional update.
- A customer-supplied `customerId` is ignored.

---

## 6. API architecture

### 6.1 REST conventions

- Base path: `/api/v1`.
- Auth handler: `/api/auth/*` (Better Auth-managed, outside versioning).
- Webhooks: `/api/v1/webhooks/*` (public but signature-verified and rate-limited).
- JSON only; `Content-Type: application/json`; body limit (e.g. 1 MB).
- Resource IDs are strings in JSON.
- Dates are ISO 8601 UTC strings.
- Money fields are integer poisha; the API does not send floats. The client formats BDT.
- Weight fields are integer grams.
- Enums are uppercase strings documented in the API contract.
- Pagination: `page` (default 1), `limit` (default 20, max 100), with `meta`.
- Filtering and sorting: explicit allow-lists per endpoint; never pass arbitrary Mongo operators.
- Errors: stable machine-readable codes plus a safe message. No stack traces in production.

### 6.2 Response envelope

Success:

```json
{
  "success": true,
  "data": {},
  "meta": { "page": 1, "limit": 20, "total": 42, "totalPages": 3 },
  "requestId": "req_..."
}
```

Error:

```json
{
  "success": false,
  "error": {
    "code": "INVALID_STATE_TRANSITION",
    "message": "This parcel cannot be dispatched from its current status.",
    "details": []
  },
  "requestId": "req_..."
}
```

Rules:

- `data` may be `null` for actions with no payload.
- `meta` is present only for collections.
- `requestId` is always present; it is logged with the request and useful in support.
- Do not expose internal error messages, Mongo errors, gateway payloads or stack traces.

### 6.3 Error handling

- A typed `AppError` carries `statusCode`, `code`, safe `message` and optional `details`.
- An async wrapper catches rejected promises (Express 5 handles many, but explicit wrapping keeps behavior consistent).
- The global error handler maps:
  - Zod validation errors → `400 VALIDATION_ERROR` with field details.
  - Mongoose `ValidationError` → `400 VALIDATION_ERROR`.
  - Mongoose `CastError` → `400 INVALID_ID`.
  - Mongo duplicate key `11000` → `409 CONFLICT` with a safe field-specific message.
  - Auth/session errors → `401 UNAUTHENTICATED`.
  - Inactive user → `403 ACCOUNT_INACTIVE`.
  - Unknown errors → `500 INTERNAL_ERROR` with a generic message.
- Log full errors server-side with the request ID; never log passwords, cookies, tokens, full gateway payloads or unnecessary PII.

### 6.4 Validation

- Zod schemas validate body, params and query at the route boundary; unknown keys are stripped or rejected.
- Business validation runs in the service (branch active, state transition, ownership, amount match).
- Mongoose validates the persistence shape as a second layer.
- Shared primitives: object ID, BD phone, email, money (non-negative integer), weight (positive integer), tracking ID, enum.
- Reject Mongo operators (`$`, dotted keys) in user input. Do not pass raw `req.query`/`req.body` into Mongo queries.
- File uploads: validate MIME type and size; never trust the extension; store outside the database; use signed URLs or controlled upload endpoints.

### 6.5 Idempotency and concurrency

- Booking: `Idempotency-Key` header or `clientRequestId` body; unique per customer. Duplicate returns the original parcel.
- Payment initiation: `Idempotency-Key`; unique key on payment; duplicate returns the same attempt/gateway session where safe.
- Transitions: conditional update on current status + branch; one winner; others get `409`.
- Payment webhooks: unique `providerEventId`; duplicate events return success without reprocessing.
- Delivery + COD: transaction + unique successful COD payment per parcel.
- Database unique indexes are the final guarantee.

### 6.6 Rate limiting

Suggested initial limits (adjust after launch):

| Scope | Limit |
|---|---|
| Auth sign-in / sign-up / password reset | Strict per IP + per identifier; Better Auth's built-in limiter |
| Public tracking | 30 requests/min/IP; lower per tracking ID if abuse appears |
| Fee quote | 60 requests/min/IP |
| Payment initiation | 10/min/customer |
| Webhook | 120/min/IP + signature verification |
| General authenticated API | 300/min/user |

In-memory limits are acceptable for a single instance. If the API scales horizontally, use a shared store (Redis or Mongo-backed) for strict global limits. Do not let rate limiting be the only defence for payments; signatures and server-side validation are primary.

---

## 7. Pricing architecture

- A `pricing_rules` collection holds versioned rates.
- The fee engine loads the single active rule and computes:
  - `billableKg = max(1, ceil(weightGrams / 1000))`
  - base = Dhaka→Dhaka ? `dhakaBaseFeePoisha` : `outsideBaseFeePoisha`
  - `fee = base + max(0, billableKg - 1) * extraKgFeePoisha`
- The public calculator uses district inputs; booking resolves the branches' districts and recomputes.
- The parcel stores a complete snapshot (`ruleId`, version, base, extra fee, billable kg, fee).
- If the active rule changes between quote and confirmation, the server returns the authoritative fee. If it differs from the client's displayed quote, respond with `409 PRICE_CHANGED` and the new quote so the UI can re-confirm. Alternatively, the UI always requests a fresh quote immediately before booking; the server is still authoritative.
- Do not hardcode fees in the frontend or in multiple backend modules. One fee engine, one rule source.

---

## 8. Payment architecture

### 8.1 Prepaid flow

```mermaid
sequenceDiagram
    participant C as Customer
    participant W as Next.js
    participant A as Express API
    participant P as Payments module
    participant G as SSLCommerz
    participant DB as MongoDB

    C->>W: Book prepaid parcel
    W->>A: POST /api/v1/parcels (Idempotency-Key)
    A->>P: create parcel + BOOKED history
    P->>DB: insert parcel
    A-->>W: parcel, trackingId, paymentStatus UNPAID
    C->>W: Pay now
    W->>A: POST /api/v1/parcels/:id/payments (Idempotency-Key)
    A->>P: verify owner, PREPAID, unpaid
    P->>DB: insert payment attempt INITIATED
    P->>G: create session (server amount, tran_id)
    G-->>P: gateway URL
    P-->>W: gateway URL
    W-->>C: redirect to hosted page
    G->>A: IPN (server-to-server)
    A->>P: verify signature/amount/currency/tran_id
    P->>DB: transaction: payment PAID + parcel PAID + event processed
    C->>W: return to success page
    W->>A: GET /api/v1/payments/:id
    A-->>W: PAID (or processing)
```

The success/fail/cancel redirect is **informational**. The server may also validate on return, but it must be idempotent with the IPN and must not trust the query string. Only server-side gateway validation marks a payment paid.

### 8.2 COD flow

- COD amount due is stored at booking (`deliveryFee + codProductAmount`).
- At delivery, the operator records the cash amount. The server requires `collected >= due`, creates the COD payment (one per parcel) and marks the parcel delivered in a transaction.
- COD payment records carry the collecting branch and operator for reconciliation.
- No card data is involved.
- Remittance/settlement to the branch/HQ and payout to the sender are open business questions; the schema can support later settlement records without changing the parcel model.

### 8.3 Payment safety invariants

- Amount is always server-derived; the gateway request uses the stored amount.
- Verify amount, currency, transaction ID and status with the gateway; never trust the browser.
- Deduplicate events with `providerEventId`; unique transaction/validation IDs.
- One successful prepaid payment per parcel, enforced by a partial unique index.
- One COD collection per parcel, enforced by a partial unique index.
- A paid/cancelled parcel cannot be charged again.
- Late payments after cancellation become refund-pending/manual review; never reactivate the parcel.
- Store raw gateway events for audit, restricted; never log them wholesale.

---

## 9. Public tracking architecture

- `GET /api/v1/public/track/:trackingId` is unauthenticated.
- Tracking ID is a high-entropy, non-sequential identifier (e.g. 60 bits of Crockford Base32). This reduces enumeration.
- The endpoint uses a dedicated projection; it never returns the parcel document.
- Allowed: Tracking ID, status, booking date, estimated date, origin/destination area, current branch (or in-transit description), movement timeline with branch name/area/district and timestamps.
- Forbidden: names, phones, emails, street addresses, staff identities, payment amounts/details, internal notes, actor IDs.
- Rate-limit per IP and optionally per Tracking ID.
- `Cache-Control: no-store` (or a very short public cache) to avoid stale/private data. If caching is added, cache only the public projection.
- Automated tests assert the exact allowed field set.

---

## 10. Admin reporting architecture

- Dashboard queries are Mongo aggregations with date ranges and indexes.
- Default range: today in Asia/Dhaka, plus all-time totals where useful; the API contract must be explicit. The client asked for "totals at any time"; provide period filters and document definitions.
- Definitions:
  - customers = users with role `CUSTOMER`
  - operators = users with role `OPERATOR`
  - branches = branches (active/inactive breakdown)
  - parcels = parcels (exclude nothing unless specified)
  - in transit = status `IN_TRANSIT`
  - delivered = status `DELIVERED`
  - failed = status `DELIVERY_FAILED`
  - prepaid revenue = sum of `payments` with `kind=PREPAID`, `status=PAID`, `paidAt` in range
  - pending prepaid = prepaid parcels with `paymentStatus in [UNPAID, PENDING]` and not cancelled
  - COD collected = sum of `payments` with `kind=COD`, `status=PAID`, `paidAt` in range
- Branch breakdown uses `branchId` on COD payments and parcel origin/destination.
- At 500/day, on-demand aggregation is fine. If reporting becomes slow, add a daily summary collection/job later; do not start with a data warehouse.

---

## 11. Environment and configuration

All configuration is environment-based and validated at startup. The API refuses to start with missing critical secrets in production.

### 11.1 API environment

| Variable | Purpose |
|---|---|
| `NODE_ENV` | `development`, `test`, `production` |
| `PORT` | API port |
| `DATABASE_URL` | MongoDB connection string (replica set) |
| `DATABASE_NAME` | Database name |
| `BETTER_AUTH_SECRET` | Auth signing/encryption secret |
| `BETTER_AUTH_URL` | Public auth base URL (the browser-facing origin) |
| `TRUSTED_ORIGINS` | Extra allowed web origins, comma-separated |
| `FRONTEND_URL` | Public origin of the web app; primary CORS origin (required in production) |
| `LOG_LEVEL` | `debug` / `info` / `warn` / `error` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth |
| `SSLCOMMERZ_STORE_ID` / `SSLCOMMERZ_STORE_PASSWORD` | Gateway credentials |
| `SSLCOMMERZ_SANDBOX` | `true`/`false` |
| `SSLCOMMERZ_IPN_URL` | Public IPN endpoint |
| `SSLCOMMERZ_SUCCESS_URL` / `FAIL_URL` / `CANCEL_URL` | Browser return URLs |
| `EMAIL_PROVIDER` / `EMAIL_API_KEY` / `EMAIL_FROM` | Password reset/invitations |
| `IMAGE_STORAGE_*` | Cloudinary/S3 credentials and folder |
| `SENTRY_DSN` | Optional error tracking |
| `RATE_LIMIT_*` | Optional overrides |

### 11.2 Web environment

| Variable | Purpose |
|---|---|
| `API_BASE_URL` | Backend deployment URL — server-side fetches and the production `/api/*` rewrite target (Stage 17C same-origin proxy; not a `NEXT_PUBLIC_*` var, never reaches the browser bundle) |
| `API_PROXY_TARGET` | Development only (Next dev proxy target) |
| `NEXT_PUBLIC_MAP_*` | Map provider public key (if map is implemented) |
| `NEXT_PUBLIC_*` | **Never** put secrets here |

### 11.3 Rules

- `.env` files are not committed; provide `.env.example` with names and safe placeholders.
- Validate env with Zod in `config/env.ts`; fail fast with a clear message.
- Separate development, staging and production databases and gateway credentials.
- Rotate secrets on a schedule and after any suspected exposure.
- Do not log connection strings, cookies, tokens, passwords or gateway payloads.

---

## 12. Deployment topology

### 12.1 Recommended: one origin behind a reverse proxy

```mermaid
flowchart LR
    U[Browser] -->|HTTPS| RP["Reverse proxy / load balancer<br/>TLS termination"]
    RP -->|"/"| N["Next.js server"]
    RP -->|"/api/*"| A["Express API"]
    A --> M[("MongoDB Atlas<br/>replica set")]
    A -->|HTTPS| G["SSLCommerz"]
    G -->|IPN| RP
    A --> S["Image storage"]
    A --> E["Email provider"]
```

Benefits:

- Cookies are first-party.
- OAuth redirects are straightforward.
- No CORS credential issues.
- One public domain, one TLS certificate.

Options:

- VPS with Caddy/Nginx + PM2/systemd + Docker, or
- A platform that supports both services behind one domain/rewrite, or
- Next.js on Vercel with rewrites to an API host (test Set-Cookie and IPN carefully).

### 12.2 Alternative: separate origins

If web and API must be separate:

- Use a shared parent domain or configure cross-subdomain cookies.
- Set explicit CORS allow-lists with credentials; never `*`.
- Test OAuth callback URLs and password reset links against the public origin.
- Ensure gateway IPN/success URLs point to the public API/web origins.
- Expect more configuration risk; document it.

### 12.3 Environments

| Environment | Purpose | Data | Gateway |
|---|---|---|---|
| Local | Development | Local Mongo or Atlas dev DB | SSLCommerz sandbox |
| Staging | Client review / QA | Synthetic/demo data | Sandbox |
| Production | Live | Real data | Live credentials |

Staging must be reachable by the client for acceptance testing and by SSLCommerz for IPN (use a public URL or tunnel).

### 12.4 CI/CD

- Lint, type-check, unit/integration tests, build on every PR.
- API: run index-creation/migration step before deploy; disable `autoIndex` in production.
- Web: build and deploy after API contract compatibility check.
- Smoke tests after deploy: health, public branches, fee quote, auth session, one read endpoint.
- Rollback plan: keep previous build; database changes must be backward-compatible (additive fields/indexes first).
- Backups: automated daily, restore tested before launch.

---

## 13. Observability and operations

- Structured JSON logs with `requestId`, route, status, latency, user ID (not PII), error code. The API currently uses a small built-in JSON logger (`src/utils/logger.ts`) so there is no extra dependency; it can be swapped for pino later without changing call sites.
- Request ID propagated from the proxy/web or generated by the API; returned to the client.
- Health endpoint: `/health` (liveness) and optionally `/health/ready` (DB connectivity).
- Error tracking (Sentry or equivalent) for 5xx and payment/webhook failures.
- Alerts: elevated 5xx, IPN failures, payment amount mismatches, DB connection issues, backup failures, disk/CPU (if self-hosted).
- Audit trail: tracking histories + payment events; optional `audit_logs` for admin actions.
- Never log passwords, session cookies, OAuth tokens, full gateway payloads, card data or full addresses/phones unless redacted.

---

## 14. Scalability plan

| Concern | Phase 1 approach | Trigger for change |
|---|---|---|
| API scale | Stateless Express; 1–2 instances | CPU/latency sustained; add instances behind proxy |
| Database | Atlas replica set, indexed queries, pagination | Slow queries; upgrade tier or add read preference for reports |
| Sessions | Mongo-backed Better Auth sessions | Already stateless; no change needed |
| Rate limiting | In-memory per instance | Multiple instances requiring global limits → Redis/Mongo store |
| Caching | Short in-memory cache for active pricing rule/public branches | Staleness or multi-instance consistency → Redis |
| Reporting | On-demand aggregations | Slow dashboards at high volume → daily summary collection |
| File storage | External object storage | No change |
| Notifications | Out of scope | Separate integration later |
| Search | Indexed queries at ~25 branches | Atlas Search/Elastic only if search complexity grows |
| Payments | Synchronous gateway calls + IPN | No queue needed; add reconciliation job if volume grows |

At 300–500 parcels/day (~180k/year), the dominant risks are correctness, security and payment handling — not throughput. Do not add distributed-system complexity before measuring a need.

---

## 15. Key architecture decisions

| # | Decision | Rationale | Consequence |
|---|---|---|---|
| ADR-01 | Modular monolith, not microservices | Small team; shared transactions; low volume | One deployable API; clear module boundaries |
| ADR-02 | Better Auth in Express | Single authorization authority | Must configure mounting/cookies carefully |
| ADR-03 | One origin in production | First-party cookies, OAuth, IPN simplicity | Reverse proxy/rewrite required |
| ADR-04 | Integer poisha/grams | Avoid floating-point and rounding bugs | API uses minor units; UI formats |
| ADR-05 | Attempt-based payments + event log | Retry, audit, replay defence | More documents, but correct financial trail |
| ADR-06 | Explicit state machine in services | Prevent illegal transitions and branch actions | Routes/controllers never set status directly |
| ADR-07 | Snapshot pricing and addresses | Historical accuracy | Some duplication by design |
| ADR-08 | MongoDB replica set + transactions | Atomic parcel/history/payment writes | Local dev needs a replica set or Atlas |
| ADR-09 | No Redis/queue initially | Simplicity at current scale | Add only when measured |
| ADR-10 | `/api/v1` versioning | Safe evolution | Breaking changes require v2 |
| ADR-11 | Public tracking projection | Privacy by design | Separate DTO/mapper, not direct model return |
| ADR-12 | Soft deactivation, no hard deletes | Referential/history integrity | Retention policy needed |

---

## 16. Architecture risks

| Risk | Impact | Mitigation |
|---|---|---|
| Better Auth in Express + proxy cookie misconfiguration | Login/session failures | Same-origin proxy; integration test early; document trusted origins |
| MongoDB without replica set | No transactions; inconsistent parcel/payment writes | Require Atlas/replica set in all shared environments; test transactions |
| Ambiguous cancellation/refund rules | Rework of state machine and payment statuses | Resolve Q-11 before Phase 4/5; isolate policy in one service |
| COD product amount missing from booking | Cannot compute COD due | Resolve Q-05 before Phase 3 |
| Payment gateway sandbox quirks | Delayed integration | Obtain credentials in Phase 0; build IPN replay tests |
| Branch scope bugs | Cross-branch data leak | Central scope helper + negative tests for every operator action |
| Suspension stale session | Suspended user retains access | Fresh DB check per request; revoke sessions on status change |
| Public tracking PII leak | Privacy breach | Allow-list DTO + automated forbidden-field test |
| History mutation | Audit integrity loss | Append-only model, no endpoints, restricted DB role optional |
| Admin lockout | Operations stop | Prevent self-suspend and last-admin suspension |
| Deployment on split domains | CORS/cookie/OAuth failures | Prefer one origin; fallback with shared parent domain |
| Image upload abuse | Malware/storage abuse | Validate type/size; signed uploads; external storage |
| Email deliverability | Password reset fails | Choose reputable provider; SPF/DKIM; test |
| Overengineering | Slower delivery | Reject queues/microservices until measured need |

---

## 17. Open architecture questions

See [open-questions.md](./open-questions.md). Architecture-affecting items:

- Better Auth collection mapping and staff Google policy (Q-14/Q-15).
- Hosting/domain/reverse proxy and SSLCommerz public URLs (Q-24).
- Email, map and image storage providers (Q-19/Q-20/Q-21).
- Admin cancellation/refund rules (Q-11).
- Payment retry/expiry and method changes (Q-12/Q-13).
- Reporting time zone and range semantics (Q-18).
- Branch deactivation behaviour (Q-17).
