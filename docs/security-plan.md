# ParcelPro — Security Plan

**Status:** Proposed for review
**Related:** [System architecture](./system-architecture.md) · [Business workflows](./business-workflows.md) · [Database design](./database-design.md)

This plan treats the client's security expectations as acceptance criteria, not optional hardening. Every control below has a corresponding test in [development-roadmap.md](./development-roadmap.md) or the security checklist in §15.

---

## 1. Security principles

1. **Deny by default.** Every route declares its access policy; an unclassified route is a defect.
2. **The server is authoritative.** UI hiding is not authorization. Pricing, state transitions, ownership, branch scope and payment confirmation are enforced in the API and database.
3. **Least privilege.** Customers see their own data; operators see their branch; admins see the system. Database and gateway credentials are scoped to their purpose.
4. **Fail closed.** Missing config, unknown role, missing session, inactive account or ambiguous state results in denial, not access.
5. **Defence in depth.** Application checks + query scoping + unique indexes + transactions + audit logs.
6. **No secrets or sensitive data in the browser.** Only public configuration is exposed via `NEXT_PUBLIC_*`.
7. **Collect and retain the minimum personal data needed.** Public tracking is a separate projection, not a filtered parcel document.
8. **Every sensitive action is traceable.** Parcel history and payment events are append-only; admin actions are logged.

---

## 2. Assets and data classification

| Asset | Classification | Notes |
|---|---|---|
| Customer name, phone, email, address | Personal data | Access limited to owner, relevant branch operator, admin |
| Receiver name, phone, address | Personal data | Access limited to relevant branch operator/admin; never public |
| Staff identity, role, branch | Internal | Never public; operator identity visible to admin only |
| Parcel status/history | Internal + limited public | Public projection contains no PII or staff identity |
| Tracking ID | Public identifier | High-entropy; functions as a bearer secret for public tracking |
| Delivery fee / COD amounts | Financial | Customer sees own; admin sees all; operators see branch |
| Payment gateway credentials/tokens | Secret | Server-only; never logged or returned |
| Session cookies / password hashes | Secret | Never exposed; HttpOnly; hashed by auth library |
| Audit logs / payment events | Sensitive internal | Admin/security access only |
| Database/backup credentials | Secret | Environment/secret manager only |

---

## 3. Threat model

| # | Threat | Vector | Impact | Primary controls | Verification |
|---|---|---|---|---|---|
| T1 | Customer reads another customer's parcel | Guess/enumerate IDs; change URL/body | Privacy breach | Ownership predicate in query; 404 for out-of-scope; no client-supplied `customerId` trusted | IDOR test for every customer endpoint |
| T2 | Customer acts on another customer's parcel (cancel/pay) | Change ID or body | Financial/operational harm | Reload by ID + ownership + status; conditional update; 404 | Negative tests |
| T3 | Operator reads another branch's parcel | Change ID/query/filter | Privacy/operational leak | Branch derived from DB user; scope predicate on origin/destination/current; 404 | Branch-scope test matrix |
| T4 | Operator performs an action on another branch's parcel | Forged body `branchId` / guessed ID | Parcel misrouting, fraud | Ignore client branch; action-specific branch check; status predicate | Per-action negative tests |
| T5 | Customer reaches staff/admin pages or APIs | URL tampering / direct API calls | Privilege escalation | Role guard on every route; Next guard is UX only; API rejects | Role matrix tests |
| T6 | User self-assigns role/status/branch | Malicious signup/profile/JSON | Privilege escalation | Server-owned fields; Better Auth `input:false`; explicit overwrite on signup | Signup/profile mass-assignment tests |
| T7 | Suspended user keeps access with an existing session | Stale cookie/cache | Unauthorized access | Status change deletes sessions; fresh DB status check every request; no stale cookie cache | Suspend-during-session test |
| T8 | Public tracking leaks PII/staff/payment data | Over-returning model fields | Privacy breach, reputational harm | Dedicated allow-list projection; DTO mapper; no direct model response; automated forbidden-field test | Contract privacy test |
| T9 | Tracking ID enumeration | Sequential/short IDs; brute force | Privacy/operational leak | 60-bit random IDs; rate limiting; monitoring; no sequential IDs | Entropy review + rate-limit test |
| T10 | Forged payment success | Client says "paid"; forged IPN | Revenue loss | Never trust redirect; server validates with gateway; amount/currency/tran_id checks | Forged-request tests |
| T11 | Replayed/duplicated payment notification | Re-send IPN | Duplicate payment/state corruption | Unique `providerEventId`; idempotent handler; conditional transition; transaction | Replay test |
| T12 | Duplicate payment for one parcel | Double-click/retry/race | Double charge | Unique partial index; server check; idempotency key; one successful prepaid payment | Concurrency test |
| T13 | Payment amount tampering | Alter amount in request/redirect | Underpayment | Amount derived server-side; gateway amount/currency verified; never accept client amount | Amount-tamper test |
| T14 | Late payment after cancellation | IPN arrives after cancel | Inconsistent funds/parcel | Do not reactivate; mark refund-pending; alert admin | Cancellation + late-IPN test |
| T15 | COD amount falsification | Operator enters lower amount | Cash loss | Server-calculated due; collected >= due; unique COD collection; branch/operator recorded | COD underpayment test |
| T16 | Duplicate COD collection | Double submit/race | False cash record | Unique partial index; conditional delivery update; transaction | Concurrency test |
| T17 | Tracking history edited/deleted | Direct API/db access | Loss of audit trail | No update/delete routes; model hooks reject; restricted DB role optional; backups | Mutation-attempt test |
| T18 | Admin lockout | Self-suspend/last admin suspended | Operations stop | Prevent self and last-active-admin status change | Admin safety tests |
| T19 | Credential stuffing / brute force | Login/reset endpoints | Account takeover | Rate limiting, generic reset responses, secure password hashing, monitoring | Rate-limit/auth tests |
| T20 | Session theft via XSS | Stored/reflected XSS | Account takeover | HttpOnly cookies, React escaping, CSP, no `dangerouslySetInnerHTML`, input validation | XSS review/CSP test |
| T21 | CSRF on state-changing actions | Cross-site form/fetch | Unauthorized actions | Same-origin deployment, `SameSite` cookie, origin checks, CSRF token if cross-origin | CSRF test |
| T22 | NoSQL injection | `$`/dotted keys in input | Data leak/bypass | Zod strict schemas; reject operators; no raw query passthrough; safe query builders | Injection tests |
| T23 | Malicious profile image | Oversized/executable/SVG upload | XSS/malware/storage abuse | Type/size validation; image re-encode; external storage; no SVG or sanitise; signed/controlled URLs | Upload tests |
| T24 | Secret leakage | Env/logs/client bundle | Gateway/DB compromise | Secret manager/env; no `NEXT_PUBLIC_` secrets; redacted logs; bundle audit; rotation | Secret scan |
| T25 | Branch deactivation leaves access | Old operator session | Unauthorized branch actions | Fresh branch/status check; block actions on inactive branch; reassign operators | Branch lifecycle test |
| T26 | Admin insider misuse | Admin account | Broad data access | Least privilege, audit logs, no silent edits, strong auth, optional MFA | Audit review |
| T27 | Backup/data loss | DB incident | Business continuity | Atlas backups, restore test, retention, encryption | Restore drill |
| T28 | Payment gateway outage | Provider failure | Pending payments | Timeouts, retries, sync endpoint, admin reconciliation, do not mark paid | Failure-mode test |

---

## 4. Authentication controls

### 4.1 Identity

- Better Auth manages password hashing, OAuth, sessions and verification tokens.
- Use a strong `BETTER_AUTH_SECRET`; rotate if exposed.
- Password policy: minimum length and block common passwords; exact policy to be documented. Do not impose arbitrary complexity that encourages weak reuse.
- Email verification policy is an open question. If disabled, password reset still requires a verified delivery channel.
- Google OAuth:
  - verify email before linking;
  - never allow Google profile data to set role/status/branch;
  - new social users become `CUSTOMER`;
  - staff Google access policy is an open question;
  - prevent account-linking takeover (do not auto-link an unverified email).

### 4.2 Session cookie

- `HttpOnly` — JavaScript cannot read it.
- `Secure` in production.
- `SameSite=Lax` for same-origin; if a split-domain deployment is unavoidable, use `SameSite=None; Secure` with a strict CORS/CSRF design.
- Scoped to the app domain/path; sensible expiry.
- Logout revokes the session; password reset revokes all sessions.
- Do not store session tokens in `localStorage` or expose them to client code.

### 4.3 Immediate suspension

The brief explicitly requires immediate lockout "even if the person is currently logged in". Implement all of:

1. On suspend/deactivate: set `status`, reason, timestamp, actor.
2. Delete all sessions for that user.
3. On every authenticated request: resolve session, then load the **fresh** user record and require `status = ACTIVE`.
4. Do not rely on a long-lived cookie cache for role/status/branch. If Better Auth's cookie cache is enabled, disable it or ensure status/role are re-read from the database.
5. Return `403 ACCOUNT_INACTIVE`; clear the cookie on the client.
6. For operators, also re-read `branchId` from the database, so reassignment takes effect immediately.
7. Audit the status change.

A suspended user's parcels continue through operations; suspension blocks access, not the parcel's journey.

### 4.4 Password reset

- Generic response for known/unknown email.
- Token single-use, expiring, high entropy.
- Reset revokes all sessions.
- Rate-limit requests per IP and per email.
- Email provider must use SPF/DKIM/DMARC; links use the public HTTPS origin.

---

## 5. Authorization controls

### 5.1 Route policy

Every route is classified:

- **Public** — no session; strict rate limit; public projection only.
- **Authenticated** — valid session + active user.
- **Role-restricted** — `CUSTOMER`, `OPERATOR`, `ADMIN`.
- **Resource-scoped** — ownership or branch predicate.
- **Action-scoped** — role + branch + current state + business preconditions.

The guard order is:

```
rate limit → session → fresh user status → role → resource scope → state/business rules → handler
```

### 5.2 Customer isolation

- All customer queries include `customerId = session.user.id`.
- `GET/PATCH/DELETE` by ID first scopes by owner; if no match, return `404`.
- Cancellation/payment actions reload the parcel with owner + status predicates and update conditionally.
- Never accept `customerId` from the request body/query.
- Customer payment queries scope by `customerId`; a payment's parcel must belong to the customer.

### 5.3 Operator branch scope

- Branch is **never** accepted from an operator request. It is read from `users.branchId`.
- The accessible parcel set is:

```
originBranchId = branch OR destinationBranchId = branch OR currentBranchId = branch
```

- Action-specific checks are stricter (see the transition table in [business-workflows.md](./business-workflows.md)).
- Out-of-scope resources return `404` to avoid confirming existence.
- Admin sees all; Admin does not inherit operator action rights in Phase 1.
- Branch reassignment changes the scope on the next request; sessions may also be revoked for clarity.
- If the branch is inactive, block parcel actions (proposed; policy TBD).

### 5.4 Admin

- Admin routes require `ADMIN`.
- No role-change endpoint in Phase 1; Admin can create operators and manage statuses, but cannot promote a customer to admin through the UI. The first Admin is seeded. If an admin-creation feature is added later, require explicit audit and confirmation.
- Admin cannot suspend self or the last active Admin.
- Admin access to PII is audited (recommended `audit_logs`).
- Consider optional IP allow-listing or MFA for admin accounts after launch.

### 5.5 Preventing URL-based access control bypass

- Next.js route guards/middleware are UX conveniences only.
- Every Express route independently enforces role/scope.
- Direct API calls with a customer cookie cannot reach operator/admin endpoints.
- Frontend route names are not secrets.

---

## 6. Public tracking privacy

### 6.1 Data minimisation

Public tracking returns a dedicated DTO, not the parcel document. Allowed fields:

- Tracking ID
- Status + status label
- Booking date
- Estimated delivery date (if known)
- Origin area/district
- Destination area/district
- Current branch name/area/district, or in-transit description
- Timeline: event type/status, timestamp, branch public info

Forbidden fields:

- Customer/sender/receiver name
- Phone, email
- Street address
- Staff/operator identity
- Payment status/amount/transaction IDs
- Internal notes, `locationText`, request IDs, actor IDs, audit data
- Any field not explicitly allow-listed

### 6.2 Enumeration resistance

- Tracking ID format: `BEC-` + 12 Crockford Base32 characters (~60 bits), e.g. `BEC-7K2M-9QX4-TP3N`.
- Server-generated with a cryptographically secure random source; unique index; retry on collision.
- No sequential/guessable IDs.
- Rate-limit public tracking per IP and per Tracking ID; monitor abnormal 404 rates.
- Do not return different messages for "not found" vs "malformed" beyond validation.

### 6.3 Caching and logs

- `Cache-Control: no-store` or a very short TTL; cache only the public projection.
- Do not log Tracking IDs together with PII; access logs may contain the path but not the response.
- Do not expose public tracking data in analytics with personal identifiers.

### 6.4 Verification

- Automated test asserts the exact allowed key set and the absence of forbidden fields.
- Manual review of the public timeline with demo data containing phones/addresses/notes.
- Test that a cancelled/delivered parcel still shows only public fields.

---

## 7. Payment security

### 7.1 Prepaid online payments

| Control | Implementation |
|---|---|
| Server-derived amount | Payment amount comes from the parcel's stored fee snapshot; ignore client amount |
| Gateway session | Create server-side with our `tran_id`; store gateway identifiers |
| No trust in redirect | Success/fail/cancel pages are informational; only server validation marks paid |
| Gateway verification | Validate successful transactions with SSLCommerz's authenticated validation API; query the authenticated session for unsuccessful returns |
| Amount/currency check | Verify BDT and exact expected amount; mismatch → not paid, alert |
| Transaction identity | `tran_id` must map to our payment; reject unknown/foreign transactions |
| Replay defence | Deterministic `providerEventId`; finalized-event short circuit; idempotent processing; unique transaction/validation IDs |
| Duplicate payment | Unique partial index permits one `PAID` prepaid payment per parcel; late additional successes are flagged `REFUND_PENDING` |
| Late payment | If parcel cancelled, mark refund-pending; do not reactivate |
| Audit | `payment_events` stores raw/processed events (restricted); admin view shows outcomes |
| PCI scope | Hosted payment page; no card numbers/CVV stored or logged |
| Rate limiting | Payment initiation and sync endpoints per customer/IP |
| Reconciliation | Pending/failed/late attempt summaries retained for display and reconciliation; attempts older than 24 hours are not auto-expired |

**IPN handler order:**

1. Rate-limit and parse; retain only the allow-listed callback fields.
2. Resolve `tran_id` to a server-created payment attempt; check whether its deterministic event ID is already finalized.
3. Verify success with SSLCommerz's validation API (or query the authenticated session when no `val_id` is returned); query the session for failed/cancelled returns.
4. Match transaction identity, exact integer-poisha amount, BDT currency and attempt before accepting an outcome.
5. Append the event with the verification outcome. Replays short-circuit; event payload/identity/verification fields remain immutable.
6. Apply the outcome transactionally and idempotently. A paid/cancelled parcel is never reactivated; late payment becomes `REFUND_PENDING`.
7. Return 2xx for handled/duplicate; 5xx only for transient internal failure.

### 7.2 COD

- Amount due is calculated at booking from the fee snapshot + product amount.
- The operator cannot lower the due amount.
- Collected amount must be an integer and `>= due`.
- One COD payment per parcel via unique partial index and transaction. A duplicate-key race maps to `409 PAYMENT_ALREADY_COMPLETED`.
- COD payment records the branch and operator; admin/branch reconciliation.
- Collection is a distinct step; delivery remains blocked until `paymentStatus = PAID`. The delivery transition and tracking event are then written transactionally.
- Prepaid delivery also requires a gateway-confirmed `PAID` status; no COD collection is requested.
- A failed delivery never creates a COD payment.
- Cash handling/remittance policy is an open business question, not a reason to weaken the record.

### 7.3 Refunds

- Automated refunds are out of scope.
- A paid cancellation records `REFUND_PENDING`; the refund is processed offline and marked `REFUNDED` by an authorised admin with a reference.
- Do not mark refunded without evidence; audit the action.
- Late/duplicate payments are flagged for manual review, never silently accepted.

---

## 8. Immutable tracking history

Controls:

1. No update/delete routes for tracking histories.
2. Mongoose model rejects update/delete query methods (pre-hooks / static guards).
3. Only the transition service inserts history; routes cannot write arbitrary events.
4. History is written in the same transaction as the parcel status update.
5. Events include server time, actor, branch and request ID; no client-supplied timestamps.
6. `branchSnapshot` preserves the location name at the time.
7. Database hardening (recommended): a custom MongoDB role with `insert`/`find` only on `tracking_histories` for the application user, or a separate append-only writer; verify this does not break transactions/reads.
8. Backups protect against accidental loss; deletion is not exposed.
9. Optional future hardening: hash-chain events for tamper evidence. Not required for Phase 1, but compatible with the schema.

**Immutability is not the same as correctness.** The history must match the state transition; use a single service path and tests.

---

## 9. Input and data protection

- **Validation:** Zod strict schemas; reject unknown keys on sensitive endpoints; validate params/query too.
- **NoSQL injection:** never pass `req.body`/`req.query` directly into Mongo; reject keys starting with `$` or containing `.`; use typed filters.
- **XSS:** React escapes by default; avoid `dangerouslySetInnerHTML`; sanitise any future rich text; CSP.
- **Output encoding:** JSON API; no HTML responses containing user data.
- **Mass assignment:** explicit allow-lists for update fields; never spread request bodies into models.
- **PII minimisation:** don't store receiver email; don't store card data; only required address fields.
- **Masking:** operator/customer/admin responses show only what the role needs; public tracking is allow-listed.
- **At-rest protection:** MongoDB Atlas encryption at rest; encrypted backups; least-privilege DB users. Application-level field encryption for phone/address is optional and should be decided with the client (it complicates search).
- **Data retention:** no hard deletes; retention/deletion policy is an open question.
- **File uploads:** type/size checks; re-encode images; reject SVG or sanitise; store externally; controlled URLs; avoid executing uploaded content.
- **Error messages:** no internal details; safe user-facing messages; log correlation ID.

---

## 10. Transport, headers, CORS and CSRF

### 10.1 Transport

- HTTPS everywhere in staging/production; HSTS.
- TLS termination at the reverse proxy/load balancer; secure cookies.
- No mixed content.

### 10.2 Headers

- `helmet` (or equivalent) with:
  - `Content-Security-Policy` (tuned for Next.js and map/image domains),
  - `X-Content-Type-Options: nosniff`,
  - `X-Frame-Options`/`frame-ancestors`,
  - `Referrer-Policy`,
  - `Permissions-Policy`,
  - HSTS in production.
- API responses `Content-Type: application/json`.
- No `Server`/framework version leakage where avoidable.

### 10.3 CORS

- Same-origin production: no permissive CORS needed.
- If split origins: explicit allow-list, `credentials: true`, no `*`, allow only required methods/headers.
- Reject unknown origins; test preflight.

### 10.4 CSRF

- Same-origin + `SameSite=Lax` + Better Auth origin checks cover normal state-changing requests.
- If any cross-site cookie mode is used, add a CSRF token (double-submit or synchroniser) to state-changing requests and verify `Origin`/`Referer`.
- Payment initiation, cancellation, admin actions and transitions are state-changing and must be protected.
- Webhooks are exempt from CSRF but use authenticated gateway validation.

---

## 11. Rate limiting and abuse prevention

| Surface | Suggested limit | Notes |
|---|---|---|
| Sign-in/sign-up/reset | Strict per IP + identifier | Exponential backoff; generic errors |
| Public tracking | 30/min/IP; per Tracking ID | Monitor enumeration |
| Fee quote | 60/min/IP | Cheap but abuseable |
| Payment initiation | 10/min/customer | Prevent gateway spam |
| Operator actions | 120/min/operator | Normal operational use |
| Admin APIs | 300/min/admin | Monitor anomalies |
| Webhook | 120/min/IP + validation | Do not let rate limiting drop legitimate retries silently; log |
| General | 300/min/user | Tune after launch |

- In-memory limits are acceptable for one instance; use a shared store if scaled.
- Rate limiting supplements, never replaces, authentication/signature checks.
- Consider CAPTCHA on repeated failed tracking or login attempts after launch.

---

## 12. Secrets and configuration

- Secrets only in server environment/secret manager; never in git, client bundles or logs.
- `NEXT_PUBLIC_*` is public by definition; audit it.
- Separate credentials per environment; SSLCommerz sandbox vs live.
- Rotate `BETTER_AUTH_SECRET`, DB passwords, gateway credentials and email/storage keys on a schedule or after exposure.
- Restrict database users: application user read/write on application collections; migration user for indexes; optional append-only role for history.
- Restrict gateway dashboard access to authorised staff.
- Validate required env at startup; fail closed if missing in production.

---

## 13. Logging, monitoring and audit

- Structured logs with request ID, route, status, latency, safe user ID, error code.
- **Never log:** passwords, session cookies, OAuth tokens, authorization headers, full gateway payloads, card data, full addresses/phones, password-reset tokens.
- Redact query strings that may contain tokens.
- Alert on:
  - spikes in 401/403/404,
  - repeated payment/IPN failures,
  - amount/currency mismatches,
  - late payments after cancellation,
  - admin status changes,
  - database/backup failures,
  - unusual tracking enumeration.
- Recommended `audit_logs` for admin actions: user status, branch status, operator branch change, parcel cancellation, pricing rule activation, manual refund.
- Retain audit/payment events per policy; tracking history indefinitely.
- Access to production logs/DB limited to authorised team members.

---

## 14. Backup, recovery and availability

- MongoDB Atlas (or equivalent) with daily automated backups; optional point-in-time recovery.
- Encrypted backups; restricted restore access.
- Test a restore before launch and periodically thereafter.
- Document RPO/RTO (proposed: RPO ≤ 24h, RTO ≤ 4h; confirm with client).
- Keep database and gateway credentials recoverable via a secure secret process.
- Staging uses synthetic/demo data; do not copy production PII without a policy.
- Monitor backup success; alert on failure.

---

## 15. Security acceptance checklist

### 15.1 Customer isolation

- [ ] Customer A cannot `GET /parcels/:id` for Customer B (404).
- [ ] Customer A cannot cancel/pay Customer B's parcel.
- [ ] Customer cannot list another customer's payments.
- [ ] Customer-supplied `customerId` is ignored.
- [ ] Customer cannot reach operator/admin API routes with a customer session.

### 15.2 Branch isolation

- [ ] Operator only sees parcels where their branch is origin, destination or current.
- [ ] Operator cannot receive/dispatch/deliver a parcel outside their branch (404).
- [ ] Operator cannot widen scope by sending `branchId` in body/query.
- [ ] Changing an operator's branch changes access immediately.
- [ ] Suspended/deactivated operator is blocked.
- [ ] Inactive branch blocks actions (policy TBD).

### 15.3 Role and suspension

- [ ] Customer cannot access admin/operator pages or APIs.
- [ ] Operator cannot access admin APIs.
- [ ] Admin can access system-wide data.
- [ ] Role/status/branch cannot be set through signup/profile.
- [ ] Suspended user's existing session is rejected immediately.
- [ ] Last active Admin cannot be suspended/deactivated; no self-suspend.
- [ ] Password reset revokes sessions.

### 15.4 Public tracking privacy

- [ ] Response contains only allow-listed fields.
- [ ] No name, phone, email, street address, staff identity or payment data.
- [ ] Internal notes are never returned.
- [ ] Tracking IDs are random and unique.
- [ ] Rate limiting works.
- [ ] Cancelled/delivered timelines remain privacy-safe.

### 15.5 Payments

- [ ] A forged success redirect does not mark paid.
- [ ] Invalid gateway validation response does not mark paid.
- [ ] Amount/currency mismatch does not mark paid.
- [ ] Replayed IPN does not duplicate payment.
- [ ] Two successful prepaid payments are impossible (unique index).
- [ ] Paid parcel cannot be charged again.
- [ ] Payment failure/abandonment leaves the booking and allows retry.
- [ ] Late payment after cancellation becomes refund-pending, not reactivation.
- [ ] COD collection below due is rejected.
- [ ] Duplicate COD collection is impossible.
- [ ] COD collection records branch/operator/time.
- [ ] No card data is stored or logged.

### 15.6 History integrity

- [ ] No API can update/delete history.
- [ ] Model rejects update/delete operations.
- [ ] Every transition writes exactly one history row in the same transaction.
- [ ] History contains actor, branch, time and status transition.
- [ ] Public projection does not expose actor/notes.

### 15.7 General

- [ ] Input validation rejects malformed/unknown fields.
- [ ] NoSQL operator injection is blocked.
- [ ] Rate limits on auth/tracking/payment.
- [ ] Secure cookies and headers.
- [ ] CORS/CSRF behaviour tested.
- [ ] Secrets absent from client bundle and logs.
- [ ] Upload type/size validated.
- [ ] Backups restore successfully.
- [ ] Error responses do not leak internals.

---

## 16. Residual risks and open questions

| Risk / question | Current position | Needed decision |
|---|---|---|
| Email verification for customers | Not specified; architecture supports it | Q-14 |
| Staff Google login/account linking | Loaded role from DB; linking policy undefined | Q-15 |
| MFA for admins | Not required; recommended post-launch | Q-26 |
| PII field-level encryption | Atlas encryption + access controls proposed | Q-18/Q-27 |
| Data retention/deletion policy | Retain business records; no hard delete | Q-18 |
| Admin IP allow-list | Optional post-launch | Q-26 |
| Refund fraud/approval | Manual process; no dual control specified | Q-11 |
| COD remittance controls | Record collection; settlement workflow undefined | Q-13 |
| Tracking ID sharing | Bearer secret by design; rate limited | Q-25 |
| Penetration test | Not scheduled; recommended before go-live | Q-28 |
| Payment gateway IP allow-list | Validation is primary; allow-list may be unstable | Q-24 |
| MongoDB custom append-only role | Recommended hardening; operational complexity | Q-29 |
| Log retention / PII redaction | 30–90 days proposed; redaction required | Q-18 |
| Branch shared devices | Session timeout/logout policy needed | Q-17 |

**Important:** these are not reasons to delay the core security controls. The controls in §4–§8 are required for launch regardless of the policy answers.

---

## 17. Security readiness review (2026-12-06)

Where the controls above stand in the actual code, for the approved **single-origin** deployment (one production origin; API and frontend served from the same site). Every "verified" row was produced by running the stated check in this review; nothing else is claimed.

**Refreshed 2026-12-07:** the auth foundation has since landed (commit `af2651d` plus review fixes). The rows below marked *(updated 2026-12-07)* were re-checked on that date; unmarked rows are as verified on 2026-12-06 (several are also covered by the automated tests).

### 17.1 Verified in the running API

| Control | Status | Evidence |
|---|---|---|
| Security headers | ✅ Implemented | Live response headers include Helmet defaults: `content-security-policy` (`default-src 'self'`…), `strict-transport-security: max-age=31536000; includeSubDomains`, `x-content-type-options: nosniff`, `referrer-policy: no-referrer`, `x-frame-options: SAMEORIGIN`, `cross-origin-opener-policy: same-origin`, `cross-origin-resource-policy: same-origin`. Tune CSP for the Next.js client and add HSTS `preload` only when TLS is confirmed (§10.1). |
| Framework fingerprinting | ✅ Implemented | `x-powered-by` explicitly disabled; no `Server` header observed. |
| CORS allow-list | ✅ Implemented | Allowed origin (`http://localhost:3000`) receives `access-control-allow-origin` and `vary: Origin`; an unknown origin (`https://evil.example`) receives **no** `access-control-allow-origin`, so browsers block it. `credentials: true` is paired with an explicit env allow-list, never `*`. |
| Fail-closed configuration | ✅ Implemented | `parseEnv` exits with code 1 when production is missing `BETTER_AUTH_SECRET`/`BETTER_AUTH_URL`/`FRONTEND_URL` or when `PORT` is malformed (tested). |
| Request ID + structured logs | ✅ Implemented | Every response carries `x-request-id`; JSON logs contain requestId, method, path, status and duration only — no headers, cookies or bodies. |
| Error handling | ✅ Implemented | Unknown routes return the `{ success: false, error: { code, message }, requestId }` envelope; no stack traces in responses (tested). |
| Body limits | ✅ Implemented | JSON and URL-encoded bodies capped at 1 MB. |
| Proxy awareness | ✅ Implemented | `trust proxy` is set to 1 hop so client IPs (rate limiting, logs) are correct behind the reverse proxy. |
| Rate limiting (§11) | ✅ **Implemented** *(updated 2026-12-07)* | `src/middlewares/rateLimit.ts`: `authRateLimiter` on `/api/auth/*` (20 state-changing/min, 120 GET/min; 1000 in tests) and `apiRateLimiter` on `/api/v1` (300/min; 2000 in tests), proxy-aware (`trust proxy = 1`), logging `rate_limit_exceeded` and returning the 429 `RATE_LIMITED` envelope, fail-open on store errors. Mounted in `app.ts` after CORS, before the routers. No automated test and not live-exercised in this review (limits intentionally not hit). |
| CSRF (§10.4) | ✅ **Implemented — layered** *(updated 2026-12-07)* | `SameSite=Lax` + `HttpOnly` session cookies (`Secure` in production), Better Auth's own origin/CSRF checks (active whenever `NODE_ENV !== 'test'`), plus `src/middlewares/originCheck.ts` rejecting state-changing requests whose Origin is outside the allow-list. Live-verified 2026-12-07: `POST /api/auth/sign-in/email` with `Origin: https://evil.example` → 403 `FORBIDDEN` with a structured `origin_check_rejected` log; a disallowed origin also receives no `access-control-allow-origin` (`tests/app.test.ts`). |
| Auth/session controls (§4) | ✅ **Implemented** *(updated 2026-12-07)* | Better Auth mounted at `/api/auth/*splat` before body parsers; guards `requireAuth` / `requireActiveUser` / `requireRole` / `requireOperatorBranchScope` in `src/middlewares/auth.ts`; immediate suspension = per-request status check + session revocation. `tests/auth.test.ts` covers registration, login, sessions, RBAC, operator/admin provisioning, suspension and branch scoping — full suite **33/33** on 2026-12-07. |
| SSLCommerz callback verification (§7) | ✅ Implemented for Stage 13 | Hosted session creation plus authenticated server-side transaction validation/session query; callbacks are rate-limited, sanitized, idempotent and do not trust browser redirects. |

### 17.2 What Phase 1 must add (design agreed for single-origin)

> **Status (2026-12-07):** all five items below have landed (`src/app.ts` middleware order, `src/middlewares/rateLimit.ts`, `src/middlewares/originCheck.ts`, `src/modules/auth/*`). This section is retained as the agreed design the implementation was built against.

1. **Rate limiting** — insert a limiter (e.g. `express-rate-limit`) after CORS and before the routers, keyed on `req.ip` (already proxy-aware). Apply the surface table in §11: strict limits on sign-in/sign-up/reset, moderate on public tracking/quote, generous on authenticated operator/admin traffic. Fail-open on store errors, log rejections, and keep it in-memory until a second instance exists.
2. **Origin validation / CSRF** — for a single-origin deployment the layered posture is:
   - session cookie with `SameSite=Lax` (blocks cross-site POST/PUT/PATCH/DELETE cookie sends),
   - Better Auth's own origin checks,
   - plus an explicit middleware that rejects state-changing requests (`POST`/`PUT`/`PATCH`/`DELETE`) whose `Origin` header, when present, is not in the allow-list — `Referer` as fallback. CORS is **not** the CSRF defence (it does not constrain non-browser clients), so this check is defence-in-depth, not redundancy.
   - Webhooks stay exempt from CSRF but must use authenticated gateway validation (§7.1).
3. **Cookie security (when auth lands)** — `HttpOnly`; `Secure` in production; `SameSite=Lax`; scoped to the API path; sensible expiry; revoke on logout and on password reset/suspension (§4.2/§4.3). No tokens in `localStorage`.
4. **Middleware integration points** — the agreed insertion order in `src/app.ts`:
   `requestId → helmet → cors → [rate limiter] → requestLogger → body parsers → [Better Auth at its required mount path] → /api/v1 routers (guards mounted per route, not globally) → notFound → globalErrorHandler`.
   Guards belong on routes: public endpoints (`/health`, `/public/*`) stay open; everything else declares `requireAuth` + role/branch scope explicitly.
5. **Immediate suspension** — status check in `requireActiveUser` plus session revocation, so a suspended user's existing session dies on the next request (§4.3).

### 17.3 Verdict

**Refreshed 2026-12-07 (after the auth foundation landed).** Checks re-run on this date: lint, type-check, build, full test suite (**33/33**), `npm audit` (0 vulnerabilities, including dev), and a live smoke against the dev server — health endpoints (`/health`, `/health/ready`, `/api/v1/health`), Helmet headers, `x-request-id`, 404 error envelope, evil-origin rejection (403 + structured log), wrong-credential login (401), and graceful SIGTERM shutdown (`server_shutdown` → `mongo_disconnected`, port released).

**Ready for Phase 1 continuation:** headers, CORS allow-list, fail-closed env validation, logging/request IDs, error envelope, body limits, rate limiting, layered CSRF/origin checks, cookie policy, guards and immediate suspension are implemented and verified.

**Still not a launch sign-off:** password reset waits on the Q-20 email provider, Google OAuth waits on client credentials, SSLCommerz production credentials/callback hosting must be configured, rate limiting has no automated test, and the §15 acceptance checklist remains the launch gate. Two legacy documents in the dev `users` collection carry no `role`/`accountStatus` and cannot pass `requireActiveUser` — review them (with approval) before Phase 1 user testing.

---

## 18. Customer booking API (Stage 9, 2026-12-07)

Where the customer parcel endpoints (`POST /api/v1/parcels`, `GET /api/v1/parcels`, `GET /api/v1/parcels/:id`) stand in the code, covering the four aspects below. Every claim is verified by `api/tests/parcel.test.ts` (26 tests, part of the full suite run on 2026-12-07).

### 18.1 Endpoints and guards

| Endpoint | Guard chain, in order |
|---|---|
| `POST /api/v1/parcels` | `requireAuth` (session → fresh user record) → `requireActiveUser` (account status; revokes sessions) → `requireRole(CUSTOMER)` → Zod body → handler (required `Idempotency-Key` checked first inside the handler) |
| `GET /api/v1/parcels` | same chain → Zod query (`.strict()`: pagination + status filter) |
| `GET /api/v1/parcels/:id` | same chain → Zod params (ObjectId) → owner-scoped query |

- Operators and admins receive `403 FORBIDDEN` on all three (the role guard runs before validation); unauthenticated requests receive `401 UNAUTHENTICATED`; suspended/deactivated accounts are refused — `403 ACCOUNT_INACTIVE` when a session survives a status change, `401` when suspension already revoked the session. Both paths are tested.
- Every repository query is scoped by the **session** customer id. Another customer's parcel is indistinguishable from a missing one (`404 NOT_FOUND`, never `403`), so existence is not leaked and cross-customer list rows can never appear.

### 18.2 Input validation and mass assignment

- Zod `.strict()` on body, query and params: undocumented keys are rejected with `400 VALIDATION_ERROR`, so `customerId`, `status`/`parcelStatus`, `paymentStatus`, `trackingId`, `deliveryCharge`, `deliveryFeePoisha` and `totalDuePoisha` can never be supplied by a client. Fees are always recomputed server-side by the pricing service; the client's price is never accepted.
- The booking service's input type has no `customerId` field at all — the parcel's owner is the session user by construction, not by filtering.
- Money (poisha) and weight (grams) are integers at the route; phones are normalised to `+8801XXXXXXXXX`; free text is trimmed and rejected if it contains HTML tags; the shared `validate` middleware rejects Mongo operator keys in every input.
- `Idempotency-Key` must be a UUID and is fingerprinted (SHA-256 of the validated body in canonical key order, stored as `parcels.clientRequestHash`), so the same key with a different payload fails `409 IDEMPOTENCY_CONFLICT` instead of silently returning an unrelated parcel.
- Response DTOs list fields explicitly — no document spreads — so internal fields (`clientRequestId`, `clientRequestHash`, `cancelledByUserId`, operator identities) never leave the API.

### 18.3 Initial status and server-owned state

Fixed at booking and never client-influenced:

| Field | Initial value |
|---|---|
| `status` | `BOOKED` |
| `paymentStatus` | `UNPAID` |
| `currentBranchId` | `null` (no branch custody yet) |
| `version` | `0` |
| `codProductAmountPoisha` | `0` for prepaid; the validated COD amount otherwise |
| `deliveryAttempts` / `statusUpdatedAt` | `0` / booking time |

- Tracking ID: server-generated only — `PP-` + 12 uppercase hex characters (48 bits per attempt); the database unique index is authoritative and a collision regenerates and retries (3 attempts). Clients cannot choose or influence a parcel's identity.
- The pricing snapshot (`ruleId`, `ruleVersion`, districts, base/extra fees, currency) is stored at booking, so later pricing-rule changes never rewrite historical parcels.
- `deliveryInstructions` is retained as an operator-only note and is never returned by any customer-facing response.

### 18.4 Booking sequence and data integrity

1. Session → fresh user → account status → role (guards in §18.1).
2. Zod validation (body/query/params) + required UUID `Idempotency-Key`.
3. Idempotency fast path: an existing parcel for `(customerId, clientRequestId)` → payload fingerprint matches → `200` with the original parcel; mismatch → `409 IDEMPOTENCY_CONFLICT`.
4. Origin and destination branch existence + `ACTIVE` (`400 BRANCH_UNAVAILABLE`, field names the offending side).
5. Server-side fee calculation via the pricing service (`400 INVALID_WEIGHT`, `503 CONFIGURATION_ERROR` when no active rule — never a hardcoded fallback).
6. COD/prepaid amount rules (`400 COD_AMOUNT_REQUIRED` / `400 INVALID_AMOUNT`).
7. Build the parcel and its `BOOKED` history row with one shared `_id` → **one MongoDB transaction**. Standalone deployments without transactions use the documented fallback: sequential writes plus a compensating delete of the parcel if the history insert fails, so no parcel ever exists without its initial history row.
8. Duplicate key on `trackingId` → regenerate and retry; duplicate key on `(customerId, clientRequestId)` → return the concurrent winner (payload-checked).
9. `201` with the documented summary (`200` on an idempotent replay).

- The append-only guarantee of tracking history is preserved: the initial row uses `create`, and the model's append-only hooks still block any later mutation of history rows.
- No new auth surface: the endpoints sit behind the existing session guards, `apiRateLimiter` and the origin/CSRF checks (§10.4, §11), and the handlers add no unauthenticated or cross-tenant path.
