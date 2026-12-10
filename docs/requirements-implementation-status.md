# Requirements Implementation Status

**Audited:** 2026-12-10 (Stage 16 full-system QA). Each requirement from the planning set is marked with its verified implementation state. Evidence is the executed test suite (`api` + `client`), the code itself, or an explicit note — page/API existence alone is never treated as proof.

**Status legend**

| Marker | Meaning |
|---|---|
| ✅ | Complete — implemented and verified by tests or direct inspection |
| ◐ | Partially complete — core works; a documented sub-part is missing/deferred |
| ❌ | Missing — not implemented (no blocker, simply not built) |
| ⛔ | Blocked — not implemented because a documented approval/open question blocks it |
| ➖ | Out of scope — explicitly excluded by the client brief or Phase 1 scope |

Sources: RA = `requirements-analysis.md`, BW = `business-workflows.md`, API = `api-design.md`, DB = `database-design.md`, SEC = `security-plan.md`, ARCH = `system-architecture.md`, OQ = `open-questions.md`.

---

## 1. Authentication, session, registration, profile

| ID | Requirement | Source | Status |
|---|---|---|---|
| AUTH-01 | Customer sign-up creates `CUSTOMER` only; duplicate email rejected; password rules; session established | RA §5.2; BW §4.1 | ✅ (`auth.test.ts`) |
| AUTH-02 | Google sign-in maps to a customer account; profile data can never set role/status/branch | RA §5.2; SEC §4.1 | ◐ implemented & config-gated (`GOOGLE_CLIENT_ID/SECRET`); live credentials not yet provided |
| AUTH-03 | Login/logout/session: HttpOnly cookie, expiry, logout revokes, suspended users blocked | RA §5.2; ARCH §4.3 | ✅ (`auth.test.ts`) |
| AUTH-04 | Password reset: generic response, single-use expiring token, revokes sessions | RA §5.2; BW §4.4 | ⛔ email provider undecided (Q-20); no reset flow exists in API or UI |
| AUTH-05 | Profile update limited to name/phone/image; role/status/email/branch not editable | RA §5.2; BW §4.5 | ✅ strict schema; privileged-field attempt rejected (`security-boundaries.test.ts`) |
| AUTH-06 | No public staff signup; operators/admins provisioned by admin; first admin via seed | RA §5.2; ARCH §4.4 | ✅ `scripts/seed-admin.ts`, `POST /admin/operators`, `POST /admin/admins` (API §5.18) |
| AUTH-07 | Public password recovery flow (Must) | RA §5.1 (PUB-05) | ⛔ same as AUTH-04 (Q-20) |
| AUTH-08 | Better Auth inside Express at `/api/auth/*`, outside the `/api/v1` envelope | API §2 | ✅ |
| AUTH-09 | Session cookie HttpOnly, Secure in production, SameSite=Lax; no tokens in localStorage | SEC §4.2 | ✅ `auth.config.ts` (`useSecureCookies: isProduction`) |
| AUTH-10 | Suspension deletes sessions immediately; fresh status check on every request → `403 ACCOUNT_INACTIVE` | RA §6.4 (BR-23) | ✅ `requireActiveUser`; revocation tested |
| AUTH-11 | Email verification policy configurable (default optional for customers) | SEC §4.1; OQ Q-14 | ◐ config default in effect; no verification emails are sent (Q-14 open) |
| AUTH-12 | Rate limiting on sign-in/sign-up/reset, strict, generic errors | API §2; SEC §11 | ✅ 20/min state-changing, 120/min GET; 429 envelope now tested |
| AUTH-13 | Operator credential provisioning (invite/temp password + forced change) | BW §12.1; OQ Q-16 | ◐ admin sets a password at creation (works, tested); invite/reset-link flow not built (Q-16) |
| AUTH-14 | Profile picture upload (MIME/size, re-encode, storage) | API §3.3; OQ Q-21 | ◐ Phase 1 = URL only (validated `safeHttpImageUrl`); file upload deferred (Q-21) |
| AUTH-15 | Email change out of Phase 1; phone optional, validated, not unique | BW §4.5; OQ Q-31 | ✅ per default; Q-31 (verification/uniqueness) still open |
| AUTH-16 | Google sign-in for customers only; staff use email/password | OQ Q-15; ARCH §4.4 | ✅ callback rejects staff social sign-in ("Staff accounts must sign in with email and password") |
| AUTH-17 | Password policy: min length + block common passwords; hashes never stored plaintext/logged | SEC §4.1 | ◐ min length 8 (Better Auth default) enforced; no common-password blocklist configured |

## 2. Roles & authorization

| ID | Requirement | Source | Status |
|---|---|---|---|
| RBAC-01 | Role server-owned; never accepted from signup/profile/Google/client body | RA §4; SEC §3 | ✅ tested (signup privileged fields, profile mass assignment) |
| RBAC-02 | Three roles; Admin is not an operator in Phase 1 | BW §1.1; API §4 | ✅ |
| RBAC-03 | Deny by default; every route has an explicit access policy | SEC §1.1 | ✅ router-level guards on every router; RBAC sweep tests |
| RBAC-04 | Guard order: rate limit → session → status → role → scope → rules | SEC §5.1 | ✅ middleware order in `app.ts` / route files |
| RBAC-05 | Customer isolation: queries scoped to session customer; out-of-scope → 404 | SEC §5.2 | ✅ IDOR tests ("never exposes another customer parcel") |
| RBAC-06 | Operator branch scope from `users.branchId`, never from request | SEC §5.3 | ✅ `requireOperatorBranchScope` reads DB only |
| RBAC-07 | Out-of-scope resources → 404, never 403 | BW §9.2 | ✅ tested |
| RBAC-08 | Action-specific checks: role + branch + status + preconditions | BW §3 | ✅ operator transition tests |
| RBAC-09 | Cannot suspend self/last active admin → `409 LAST_ADMIN_PROTECTED` | RA §6.4 (BR-27) | ✅ `admin.test.ts` |
| RBAC-10 | Next.js guards are UX only; Express enforces independently | API §9 | ✅ `proxy.ts` is cookie-presence only; server components + API verify |
| RBAC-11 | Inactive branch blocks operator parcel actions | SEC §5.3; OQ Q-17 | ✅ tested (Q-17 default implemented) |
| RBAC-12 | Branch reassignment takes effect next request (fresh read) | BW §12.2 | ✅ per-request DB read |
| RBAC-13 | No role-change endpoint; first admin seeded | SEC §5.4 | ✅ (no role-change route exists) |
| RBAC-14 | Admin oversight only; operational transitions require an operator | API §4; OQ Q-33 | ✅ no admin transition endpoints (Q-33 default) |
| RBAC-15 | Security test gate: IDOR/branch/role/suspension/payment/history suites | SEC §15; RA §7 | ✅ all suites executed green (Stage 16) |

## 3. Branch listing & public data

| ID | Requirement | Source | Status |
|---|---|---|---|
| BRCH-01 | Landing page with coverage, quick tracking search, loads without login | RA §5.1 (PUB-01) | ✅ |
| BRCH-02 | Branch map of Bangladesh, searchable (Should) | RA §5.1 (PUB-02) | ❌ not built; map provider undecided (Q-19) |
| BRCH-03 | `GET /public/branches` — active branches, search/filter, paginated | API §3.2 | ◐ serves all branches sorted by name; no search/filter/pagination yet |
| BRCH-04 | `GET /public/branches/:branchCode` — active branch detail | API §3.2 | ◐ works (case-normalised, tested); does not filter inactive (see BRCH-09) |
| BRCH-05 | `GET /public/coverage` summary (optional) | API §3.2 | ❌ optional, not built |
| BRCH-06 | Public responses contain no private data | RA §5.1 | ✅ branch documents hold business contact data only; tested |
| BRCH-07 | Only ACTIVE branches selectable for bookings/operator assignment | RA §6.5 (BR-29) | ✅ booking + operator assignment tests reject inactive branches |
| BRCH-08 | `branchCode` unique (uppercase, pattern); other fields never unique | RA §6.5 (BR-28) | ✅ unique index + model tests |
| BRCH-09 | Public list filtered to `ACTIVE` only | API §3.2; OQ §12.2 | ⛔ deliberately deferred — needs `status` backfill approval (pre-status legacy docs would vanish); locked in by test |

## 4. Pricing & booking

| ID | Requirement | Source | Status |
|---|---|---|---|
| PRICE-01 | Fee calculator: origin/destination/weight → cost, server-side, breakdown | RA §5.1 (PUB-03) | ✅ endpoint + 40+ pricing tests (live calls 503 until a rule is seeded — PRICE-09) |
| PRICE-02 | Versioned `pricing_rules`, one active rule, audited activation | RA §6.1 (BR-03) | ◐ model/indexes done; admin UI/endpoints not built (Q-34) |
| PRICE-03 | Formula: `billableKg = max(1, ceil(g/1000))`, ৳60/৳120 base, +৳20/kg | RA §6.1; BW §5.4 | ✅ boundary tests (500 g→৳60, 1 kg→৳60, 1.5 kg→৳80, 4.5 kg→5 kg…) |
| PRICE-04 | Recalculate at booking; price changed → `409 PRICE_CHANGED` | BW §5.4 | ❌ not enforced — request contract carries no quote reference (documented gap) |
| PRICE-05 | Single active rule; missing/conflicting → `503 CONFIGURATION_ERROR`; no hardcoded fallback | BW §5.2 | ✅ tested |
| PRICE-06 | Fee quote accepts districts or branch IDs, never mixed; strict body | API §5.1 | ✅ tested |
| PRICE-07 | Positive integer grams ≤ rule max; non-negative integer poisha | API §6 | ✅ tested (fractional/negative rejected) |
| PRICE-08 | Quote returns `pricingRuleId`+version; booking snapshots them | API §5.1 | ◐ quote returns both; booking snapshot write not implemented (documented Stage 8 gap) |
| PRICE-09 | Seed pricing rule (৳60/৳120/৳20) | OQ §12.2 | ⛔ awaiting client approval (Q-01/Q-02/Q-04) — fee quotes and booking return 503 in a live environment |
| PRICE-10 | Price by branch districts; receiver address never changes the fee | RA §6.1 (BR-02) | ✅ tested |
| BOOK-01 | Booking preconditions (active customer/branches, weight, parties, method, idempotency key) | BW §5.1 | ✅ `parcel.test.ts` |
| BOOK-02 | Booking pipeline: validate → rule → fee → tracking ID → parcel + history | BW §5.2 | ✅ tested |
| BOOK-03 | `Idempotency-Key` (UUID); same key+payload → replay; different → 409 | API §8.1 | ✅ tested incl. concurrent collision |
| BOOK-04 | Booking error table codes | BW §5.7 | ✅ each code covered by tests |
| BOOK-05 | Server-owned fields never accepted from client | SEC §18.2 | ✅ strict schemas; money/status mass-assignment refused (tested) |
| BOOK-06 | Server-generated unique tracking ID; regenerate on collision | BW §5.2 | ✅ unique index + collision test |
| BOOK-07 | Sender/receiver snapshots; phone normalised; no HTML | BW §5.5 | ✅ validated + normalised |
| BOOK-08 | Same-branch booking skips dispatch/receive-destination | BW §5.6 | ✅ tested |
| BOOK-09 | `estimatedDeliveryDate` exists, null until SLA rule | DB §5.3; OQ Q-08 | ◐ field exists and is always `null` (SLA undecided, Q-08) |
| BOOK-10 | COD amount rules; `totalDue = fee + cod` | API §5.2 | ✅ tested |
| BOOK-11 | `category` free text; `declaredValuePoisha` uncapped; never affect price | API §5.2; OQ Q-41/Q-44 | ◐ accepted as optional fields; taxonomy/cap decisions open (Q-41/Q-44) |
| BOOK-12 | Max weight/dimensions/prohibited items validation | RA §6.1 (BR-05); OQ Q-04 | ⛔ weight cap enforced from the (unseeded) rule; dimensions/items undecided (Q-04) |

## 5. Parcel lifecycle

| ID | Requirement | Source | Status |
|---|---|---|---|
| LIFE-01 | Eight states; `DELIVERED`/`CANCELLED` terminal | BW §1.2 | ✅ model + service tests |
| LIFE-02 | Transition table T1–T9 with actor/branch/history per action | BW §3 | ✅ T1–T7 implemented & tested; T8/T9 see LIFE-12/13 |
| LIFE-03 | Conditional updates on current status; predicate fail → 409 | BW §3 | ✅ tested incl. duplicate/concurrent transitions |
| LIFE-04 | Exactly one history row per transition, append-only | DB §5.4 | ✅ "writes history exactly once" test |
| LIFE-05–09 | receive-origin / dispatch / receive-destination / out-for-delivery / deliver (payment required) | BW §3 (T1–T5) | ✅ full happy-path chain test |
| LIFE-10 | fail: enum reason, attempt+1, no COD payment created | BW §3 (T6) | ✅ tested |
| LIFE-11 | retry from `DELIVERY_FAILED` without inflating attempts | BW §3 (T7) | ✅ tested; attempt limit policy still TBD (Q-22) |
| LIFE-12 | Customer cancel while `BOOKED`, owner only, terminal | BW §3 (T8); RA §6.3 | ❌ route intentionally not registered (`parcel.route.ts`); no cancel API or UI exists |
| LIFE-13 | Admin cancel with reason; allowed statuses TBD | BW §3 (T9); API §5.14 | ⛔ Q-11 open; endpoint absent (404 asserted by test) |
| LIFE-14 | State machine is the single authority; routes never set status | DB §6 | ✅ no parcel status-write endpoint outside operator actions |
| LIFE-15 | Direct routing (+ same-branch); multi-hop out of Phase 1 | RA §11 | ✅ |
| LIFE-16 | Inactive destination blocks dispatch | BW §9.4 | ✅ branch preconditions tested |
| LIFE-17 | `currentBranchId` semantics per status | DB §5.3 | ✅ schema tests |
| LIFE-18 | Server-computed `availableActions` on operator rows | API §5.9 | ✅ tested |
| LIFE-19 | Failed parcel stays at destination; retries until policy | RA §6.6 (BR-33) | ◐ retry works; max-attempts policy undecided (Q-22) |
| LIFE-20 | Cancelled/delivered terminal forever | RA §6.3 | ✅ |

## 6. Customer parcels

| ID | Requirement | Source | Status |
|---|---|---|---|
| CUS-01/02 | Own-parcel list with pagination + status filter | RA §5.3; API §5.3 | ◐ pagination + status filter work; `search`/`from`/`to`/`sort` not implemented (documented) |
| CUS-03 | Own parcel detail with fee breakdown; no internal IDs/operator identities | API §5.4 | ✅ tested |
| CUS-04 | Owner timeline excludes actor/notes/locationText | API §5.4 | ✅ tested |
| CUS-05 | Cancel booking while `BOOKED` | RA §5.3 (CUS-04) | ❌ see LIFE-12 (not routed) |
| CUS-06 | Customer payment history view (Should) | RA §5.3 (CUS-05) | ❌ endpoints/UI not built (documented deferral) |
| CUS-07 | Pay online / retry unfinished prepaid payment | RA §5.3 (CUS-03) | ✅ initiation + new-attempt retry tested; `GET /payments/:id` owner-scoped |
| CUS-08 | Cancel appends history with actor/reason; payment handling per state | RA §6.3 (BR-20) | ❌ depends on CUS-05 |
| CUS-09 | Profile changes never rewrite a booked parcel snapshot | BW §15.17 | ✅ sender/receiver stored per parcel |

## 7. Public tracking

| ID | Requirement | Source | Status |
|---|---|---|---|
| TRK-01 | Public tracking by Tracking ID only (Must) | RA §5.1 (PUB-04) | ❌ endpoint `GET /public/track/:trackingId` does not exist; `/track` page shows "launching soon" |
| TRK-02/03 | Public projection allow-list; never expose PII/payment/staff data | RA §6.8; SEC §6.1 | ❌ nothing public is exposed today (the safe projection is what remains to be built) |
| TRK-04 | Automated test asserting the exact allowed key set | RA §5.7 | ❌ blocked by TRK-01 |
| TRK-05 | `GET /public/track/:trackingId`, rate-limited, 404 for unknown | API §3.2 | ❌ |
| TRK-06 | Public status labels for all 8 statuses | BW §8.2 | ◐ label map exists client-side (`parcelStatusLabel`); not exposed publicly |
| TRK-07 | Tracking ID high-entropy, rate-limited per IP and ID | RA §11 (8); OQ Q-25 | ◐ IDs are server-generated + unique; format decision open (Q-25); public endpoint absent |
| TRK-08 | `Cache-Control: no-store` on public tracking | SEC §6.3 | ❌ N/A until TRK-01 exists |
| TRK-09 | Every movement recorded; history append-only | RA §5.7 | ✅ model rejects update/delete (tested) |
| TRK-10 | Customer full timeline, ownership-checked, read-only | RA §5.7 | ✅ tested |
| TRK-11 | History survives branch/user changes; no cascade delete | RA §5.7 | ✅ (no delete endpoints exist) |
| TRK-12/13 | Cancelled/delivered show public fields only; actor stored not exposed | SEC §6.4 | ✅ owner timeline omits actor (tested) |

## 8. Prepaid payments (SSLCommerz)

| ID | Requirement | Source | Status |
|---|---|---|---|
| PAY-01/02 | `PAID` only via server-side gateway validation, never from redirects | RA §6.2 (BR-11) | ✅ `validateTransaction`/`querySession` server-side; tested |
| PAY-03 | Failed payment keeps booking; retry = new attempt | RA §5.6 (PAY-03) | ✅ tested |
| PAY-04 | No double charging: 409 + unique constraint | RA §6.9 (BR-38) | ✅ tested + partial unique index |
| PAY-05 | Forged/replayed notifications cannot create false payments | RA §6.9 (BR-40) | ✅ allow-listed payload, amount/currency/identity match, `providerEventId` dedup — all tested |
| PAY-06 | Management sees every payment and outcome | RA §5.6 (PAY-06) | ✅ admin payments list/detail |
| PAY-07 | Payment state machine | BW §6.1 | ✅ tested |
| PAY-08 | Initiation: owner + PREPAID + server amount + Idempotency-Key | BW §6.2 | ✅ tested |
| PAY-09 | Gateway session server-side; BDT; our `tran_id`; web URLs | BW §6.2 | ✅ (needs live sandbox credentials — PAY-24) |
| PAY-10 | Return pages informational only | BW §6.3 | ✅ returns redirect to app; state set only by validation |
| PAY-11 | IPN order: allow-list → dedup → server validation → match → idempotent apply → 2xx; 5xx transient only | SEC §7.1 | ✅ implemented; gateway errors map to 502/503, invalid → recorded + acked |
| PAY-12 | `providerEventId` unique; duplicates acked without reprocessing | BW §6.4 | ✅ tested |
| PAY-13 | Two attempts paid → second `REFUND_PENDING` | BW §6.6 | ✅ tested |
| PAY-14 | Payment after cancellation → `REFUND_PENDING`, parcel stays cancelled | RA §6.2 (BR-13) | ✅ tested |
| PAY-15 | Amount/currency mismatch → not paid, event error | BW §6.4 | ✅ tested |
| PAY-16 | Webhook endpoints public, gateway-verified, rate-limited | API §3.6 | ✅ 120/min limiter on all four |
| PAY-17 | `GET /payments/:id` owner/admin; no raw gateway payload; redirect never changes state | API §5.7 | ✅ tested |
| PAY-18 | No auto-expiry of attempts/bookings | BW §6.2 (Q-12 resolved) | ✅ |
| PAY-19 | Gateway ID mapping (`transactionId`=tran_id, `validationId`=val_id…) | DB §5.5 (Q-43) | ✅ resolved & implemented |
| PAY-20 | `payment_events` append-only with guarded processing update | DB §5.6 | ✅ model tests |
| PAY-21 | One successful prepaid payment per parcel (partial unique index) | DB §5.5 | ✅ tested |
| PAY-22 | No card numbers/CVV stored or logged (hosted page) | SEC §7.1 | ✅ event payload allow-list excludes PAN/CVV |
| PAY-23 | Rate limit payment initiation 10/min/customer | SEC §11 | ◐ limiter exists at **20/min** (shared with COD collection) — variance documented in `security-audit.md` |
| PAY-24 | Client provides sandbox credentials + IPN-reachable URL | RM Phase 0/5 | ⛔ awaiting client credentials |

## 9. COD collection & delivery

| ID | Requirement | Source | Status |
|---|---|---|---|
| COD-01/02 | COD due computed at booking; `UNPAID` until delivery | BW §7.1 | ✅ tested |
| COD-03 | Collection is a distinct step before delivery | BW §7.2 | ✅ `POST /operator/parcels/:id/cod-collection` |
| COD-04 | Server verifies collected ≥ due; shortfall → 400 | RA §6.2 (BR-10) | ✅ tested |
| COD-05 | Delivery blocked until payment `PAID` (COD collected or prepaid confirmed) | BW §7.2 | ✅ tested |
| COD-06 | Overpayment allowed; change not revenue | BW §7.2 (Q-38) | ✅ `amountDue` + `amountCollected` stored separately |
| COD-07 | One COD payment per parcel; duplicate → 409 | BW §7.2 | ✅ tested |
| COD-08 | Collection stores branch, operator, time | DB §5.5 | ✅ |
| COD-09 | Failed delivery never creates a COD payment | RA §6.6 (BR-34) | ✅ fail path writes no payment (tested) |
| COD-10 | COD reconciliation views (branch/admin dashboards) | BW §7.3 | ✅ operator + admin dashboards and reports (Stage 13–15) |
| COD-11 | Remittance/settlement to sender | BW §7.3; OQ Q-13 | ➖ explicitly not Phase 1 (recording only) |

## 10. Admin management

| ID | Requirement | Source | Status |
|---|---|---|---|
| ADM-01 | Dashboard totals/breakdowns with documented definitions, Dhaka day | RA §5.5; BW §13.1 | ✅ `admin.test.ts` incl. period scoping |
| ADM-02 | Branch add/edit/activate-inactivate; no history deletion | RA §5.5 | ✅ tested |
| ADM-03 | Operator create/assign/reassign/suspend; session revocation | RA §5.5; BW §12 | ✅ tested |
| ADM-04 | User search/filter/suspend; last-admin protection | RA §5.5 | ✅ tested |
| ADM-05 | Parcel oversight: list/search/filter; read-only inspection | RA §5.5 | ✅ tested (cancel = ADM-10) |
| ADM-06 | Payment monitoring incl. COD; no card data | RA §5.5 | ✅ tested |
| ADM-07 | `GET /admin/dashboard?from&to`, admin-only, aggregation-backed | API §5.11 | ✅ |
| ADM-08 | `PATCH /admin/users/:id/status` with reason + last-admin guard | API §5.12 | ✅ tested |
| ADM-09 | `POST/PATCH /admin/operators`; no credentials in response | API §5.13 | ✅ tested |
| ADM-10 | Admin cancel endpoint | API §5.14 | ⛔ Q-11 open |
| ADM-11 | Admin payments read-only | API §5.15 | ✅ "no payment write endpoints" test |
| ADM-12 | Optional admin pricing-rules endpoints (or seed script) | API §3.5; OQ Q-34 | ⛔ neither the endpoints nor an approved seed exist (Q-34 + seed approval) |
| ADM-13 | Optional audit-log collection + UI | RA §8.2; DB §5.8 | ❌ optional; not built (status changes persist actor fields on records) |
| ADM-14 | Optional `PATCH /admin/payments/:id/refund` | API §5.14 | ⛔ refund rules undefined |
| ADM-15 | Branch deactivation blocks bookings/actions; history retained | BW §12.4 | ✅ tested |
| ADM-16 | Branch `division`/`location`/`email` fields + `{status,division,district}` index | DB §2.2; OQ §12.2 | ◐ `status` exists; `division`/`location`/`email` not added (documented OQ §12.2 gap) |

## 11. Reports, analytics & CSV — scope addition

> **Scope flag:** RA §8.2 lists exportable reports as *"not requested; would be an addition"*. The whole domain below was added in Stage 15 and should be acknowledged by the client.

| ID | Requirement | Source | Status |
|---|---|---|---|
| RPT-01 | `GET /admin/reports/analytics?from&to` KPIs + chart series | API §5.17 | ✅ tested |
| RPT-02 | Parcel report + export with filters/sort/streamed CSV | API §5.17 | ✅ tested |
| RPT-03 | Branch performance report + export | API §5.17 | ✅ tested |
| RPT-04 | Payment & COD report + export | API §5.17 | ✅ tested |
| RPT-05 | CSV streaming (200-row cursor), headers, filter parity | API §5.17 | ✅ 5,000-row streaming test |
| RPT-06 | CSV formula-injection guard; consistent money/date formats; no internals | API §5.17 | ✅ unit + integration tests |
| RPT-07 | ADMIN-only on every reporting endpoint incl. exports | API §3.5 | ✅ RBAC sweep |
| RPT-08 | `meta.period` echo; strict queries; `from > to` → 400 | API §5.17 | ✅ tested |
| RPT-09 | Documented metric definitions (success rate, attribution, paidAt) | API §5.17 | ✅ documented + report↔dashboard agreement test |

## 12. Data & integrity

| ID | Requirement | Source | Status |
|---|---|---|---|
| DATA-01 | Integer poisha everywhere; no floats | DB §1.2 | ✅ schema + calculation tests |
| DATA-02 | Integer grams; billable kg derived | DB §1.3 | ✅ tested |
| DATA-03 | UTC storage; Asia/Dhaka boundaries and display | DB §1.4 | ✅ `dhaka-period.ts` server-side; client `formatDhaka*` helpers (2 browser-TZ renderings fixed in Stage 16) |
| DATA-04 | Unique `parcels.trackingId` | DB §7 | ✅ unique index + collision test |
| DATA-05 | Unique `branches.branchCode` | DB §5.2 | ✅ unique index + duplicate test |
| DATA-06 | Unique `(customerId, clientRequestId)` | DB §7 | ✅ tested |
| DATA-07 | One successful payment per `(parcelId, kind)` (partial unique) | DB §5.5 | ✅ tested |
| DATA-08 | Unique transactionId/idempotencyKey/validationId (partial) | DB §7 | ✅ model tests |
| DATA-09 | Unique `payment_events.providerEventId` | DB §5.6 | ✅ tested |
| DATA-10 | Unique pricing version + single active rule | DB §5.7 | ✅ tested |
| DATA-11 | Tracking history append-only (model rejects update/delete) | DB §1.7 | ✅ tested |
| DATA-12 | `payment_events` append-only except guarded processing update | DB §5.6 | ✅ tested |
| DATA-13 | Historical snapshots (parties, pricing, branch) | DB §4.1 | ✅ booking stores snapshots; profile edits don't touch parcels |
| DATA-14 | No hard deletes of business records | DB §10 | ✅ suspend/inactivate only; no delete endpoints |
| DATA-15 | Production `autoIndex` off + explicit reviewed index script | DB §7, §11.3 | ◐ `autoIndex: NODE_ENV !== 'production'` done; **no explicit index script exists yet** (dev autoIndex creates them; must be run/verified before production) |
| DATA-16 | Two-layer validation (Zod strict + Mongoose) | DB §8.1 | ✅ |
| DATA-17 | Normalisation (email/branch code/tracking/phone/employeeId) | DB §8.3 | ✅ tested |
| DATA-18 | Referential checks in services (no FKs) | DB §8.4 | ✅ |
| DATA-19 | Transactions for multi-doc writes; documented fallback | DB §1.8, §9 | ◐ booking uses the documented sequential + compensating-delete fallback; production MongoDB should still be a replica set (deployment requirement) |
| DATA-20 | Cross-field rules rejected, never silently repaired | DB §11.4 | ✅ model tests |
| DATA-21/22 | Original schema reconciled field-by-field | DB §2.3 | ✅ documented in DB §2.3 |
| DATA-23 | Unique email; sparse employeeId; role/status indexes | DB §5.1 | ✅ |
| DATA-24 | Retention/backups/log redaction policy | DB §10; SEC §14 | ❌ operational policy not configured (see `production-readiness.md`) |
| DATA-25 | Legacy `branches` field migration script | DB §11.2.1 | ⛔ written but never executed — requires approval |
| DATA-26 | Collections inventory controlled | DB §1.11 | ✅ |

## 13. API conventions & error handling

| ID | Requirement | Source | Status |
|---|---|---|---|
| API-01 | `/api/v1` + `/api/auth/*`; JSON/UTF-8; ISO UTC dates | API §1 | ✅ |
| API-02/03 | Success/error envelopes; user-safe messages; no internals | API §1.1–1.2 | ✅ `error-handling.test.ts` (generic 500, no stack) |
| API-04 | Status-code table | API §1.3 | ✅ verified across suites (401/403/404/409/429/500/502/503) |
| API-05 | Pagination page/limit/max, meta shape | API §8.2 | ✅ limit caps tested (100 general / 50 operator) |
| API-06 | Sort/filter allow-lists; unknown values rejected | API §8.3 | ✅ strict schemas tested |
| API-07 | 1 MB body limit | API §1 | ✅ configured; 413 path handled |
| API-08 | Stable error-code catalogue | API §7 | ✅ |
| API-09 | Typed AppError + global mapping + logged by requestId | ARCH §6.3 | ✅ |
| API-10 | `X-Request-Id` round-trip | API §1 | ✅ tested |
| API-11 | Validation summary rules | API §6 | ✅ |
| API-12 | Idempotency conventions | API §8.1 | ✅ booking + payment keys; webhook event IDs |
| API-13 | Date filter semantics | API §6 | ✅ Dhaka-day tests |
| API-14 | Versioning policy | API §1 | ✅ policy documented |
| API-15 | OpenAPI document + contract tests | API §10 | ❌ deferred until endpoints stabilise (documented) |
| API-16 | Frontend integration helper (envelope, 401→login, 403→suspension) | API §9 | ✅ `api-client.ts` |

## 14. Rate limiting & security controls (summary — detail in `security-audit.md`)

| ID | Requirement | Source | Status |
|---|---|---|---|
| SEC-01 | Six security principles | SEC §1 | ✅ |
| SEC-02 | Threat-model controls T1–T28 | SEC §3 | ✅ verified where implemented (see security audit for per-threat verdicts) |
| SEC-03 | Documented rate-limit tiers | SEC §11 | ◐ implemented with two variances: payment initiation 20/min (spec 10/min), fee quote shares the general 300/min (spec 60/min); tracking tier N/A (endpoint missing) |
| SEC-04 | Implemented limiters (auth/API/operator/payment/webhook) | SEC §17.1 | ✅ **now automated** (429 envelope test added Stage 16) |
| SEC-05 | Layered CSRF (SameSite + origin allow-list) | SEC §10.4 | ✅ tested |
| SEC-06 | helmet + no framework fingerprint | SEC §10.1 | ✅ tested (`x-powered-by` absent) |
| SEC-07 | CORS explicit allow-list, credentials, no `*` | SEC §10.3 | ✅ tested |
| SEC-08 | Strict schemas, `$`-key rejection, no `dangerouslySetInnerHTML` | SEC §9 | ✅ tested; client grep confirms zero `dangerouslySetInnerHTML` |
| SEC-09 | Secrets env-only; validated at startup | SEC §12 | ✅ zod env schema; no secrets in git history (all 29 commits scanned) |
| SEC-10 | Structured logs, no sensitive fields | SEC §13 | ◐ request logs carry method/path/status/requestId only; **alerting/Sentry not configured** (ops) |
| SEC-11 | Backups + restore test | SEC §14 | ❌ no hosting/backup configured yet (ops) |
| SEC-12 | Security acceptance checklist §15 | SEC §15 | ◐ automated parts pass; external pen test (Q-28) not done |
| SEC-15 | Security tests in CI | RM §5.1 | ◐ suites exist and are green; **no CI pipeline runs them** (DEP-06) |

## 15. Non-functional & deployment

| ID | Requirement | Source | Status |
|---|---|---|---|
| NFR-01 | Authz tests + no credential exposure | RA §7 | ✅ |
| NFR-02 | No PII in public APIs/logs | RA §7 | ✅ (public surface today: branches, fee quotes, health) |
| NFR-03 | Usable by branch staff; mobile-first | RA §7 | ◐ responsive layout built; no formal usability walkthrough yet |
| NFR-04 | p95 < 3 s public pages | RA §7 | ❌ not measured (no load test) |
| NFR-05 | No duplicates under concurrency | RA §7 | ✅ concurrency tests (booking, receive, payment) |
| NFR-06 | Full movement/payment traceability | RA §7 | ✅ append-only history + payment events |
| NFR-07 | Scales to 25+ branches; load test | RA §7 | ❌ not load-tested (indexed queries + pagination in place) |
| NFR-08 | English at launch; strings centralised | RA §7 | ✅ |
| NFR-09 | Hosting, HTTPS, backups, monitoring | RA §7 | ❌ not provisioned (see `production-readiness.md`) |
| NFR-10 | Maintainable stack (TS strict, Zod, tests) | RA §7 | ✅ |
| NFR-11 | Responsive on current browsers | RA §7 | ◐ build + spot checks; no cross-browser smoke executed |
| NFR-12 | Accessibility basics (labels, keyboard, contrast) | RA §7 | ◐ labels/alt/aria spot-checked; no full WCAG audit |
| NFR-13 | One component library/design tokens | RA §7 | ✅ shadcn/ui + Tailwind tokens |
| NFR-14 | Definition of done per release | RM §8 | ◐ met for code/test/docs; client sign-off + staging smoke pending |
| DEP-01 | Single production origin reverse proxy | ARCH §12.1 | ✅ design implemented (`next.config` + `API_PROXY_TARGET` dev proxy) |
| DEP-02 | Env validated at startup, fail closed in production | ARCH §11.3 | ✅ `env.schema.ts` (production-required keys, ≥32-char secret) |
| DEP-03 | Env vars documented | ARCH §11.1–11.2 | ✅ `.env.example` files match the schema (verified Stage 16) |
| DEP-04 | `.env` never committed; templates provided | ARCH §11.3 | ✅ git-ignored; history scan clean |
| DEP-05 | Local/staging/production environments | ARCH §12.3 | ❌ only local dev exists |
| DEP-06 | CI/CD: lint, type-check, tests, build per PR + index step | ARCH §12.4 | ❌ no CI configuration exists |
| DEP-07 | Health endpoints, structured logs, error tracking, alerts | ARCH §13 | ◐ health + logs done; Sentry/alerts not configured |
| DEP-08 | No premature infra (no Redis/queues) | ARCH §14 | ✅ |

---

## Summary

| Status | Count (approx.) |
|---|---|
| ✅ Complete | ~130 |
| ◐ Partially complete | ~35 |
| ❌ Missing | ~25 |
| ⛔ Blocked | ~15 |
| ➖ Out of scope | ~8 |

**The five most consequential gaps** (with their unblockers):

1. **Pricing rule seed** — booking and fee quotes fail `503` in any live environment until Q-01/Q-02/Q-04 are approved and one rule document is created (⛔).
2. **Password reset / recovery** (AUTH-04/07, a Must) — needs an email provider decision (Q-20).
3. **Public tracking** (TRK-01, a Must) — endpoint and safe projection never built; needs Q-25 (tracking format) at latest.
4. **Customer cancellation** (CUS-05/LIFE-12) — route not registered; paid-parcel refunds interact with the open refund rules (Q-11).
5. **Admin cancel + refund marking** (ADM-10/ADM-14) — blocked on Q-11.

Full unblocker list: `open-questions.md`; deployment steps: `production-readiness.md`.
