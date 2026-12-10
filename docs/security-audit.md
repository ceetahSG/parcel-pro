# Security Audit — Stage 16

**Date:** 2026-12-10 · **Method:** white-box code review of the full API and client, cross-referenced against `security-plan.md` (threat model T1–T28, §11 limits, §15 checklist), plus automated boundary tests actually executed in this stage. **No critical or high-severity vulnerabilities were found.** Issues found were two functional timezone defects (fixed) and documentation/test gaps (fixed). Everything else below is either verified-secure or a consciously documented variance.

## 1. Findings

### 1.1 Fixed during this audit

| ID | Severity | Finding | Resolution |
|---|---|---|---|
| S-16-01 | Low (functional/privacy-adjacent) | Two UI date renderings used the browser's local timezone instead of Asia/Dhaka (`admin/page.tsx` account dates, `booking-form.tsx` estimated delivery) — users in other timezones could read the wrong calendar day, violating DATA-03 | Both switched to `formatDhakaDate()` (server-approved Dhaka formatter) |
| S-16-02 | Info (process) | `POST /admin/admins` — a live admin-provisioning endpoint absent from `api-design.md` and from the test suite (undocumented attack surface) | Documented (§3.5 row + new §5.18) and tested (201 happy path, 401/403 role sweep, 400 payload validation, no credential echo) |
| S-16-03 | Info (process) | Rate limiting had no automated test — `security-plan.md` §17.1 lists this as a known gap | 429 `RATE_LIMITED` envelope, draft-8 `RateLimit-*` headers and in-window persistence now asserted |
| S-16-04 | Info (process) | Public branch endpoints and `PATCH /me` privileged-field rejection had no tests | 4 tests added |

### 1.2 Documented variances (accepted, not fixed)

| ID | Item | Spec | Actual | Rationale |
|---|---|---|---|---|
| S-16-V1 | Payment action rate limit | 10/min per customer (SEC §11) | 20/min (shared by prepaid initiation + COD collection) | Raising risk of false 429s at a busy branch outweighs the marginal benefit; the limiter is keyed per user, not IP. **Action:** confirm with client or tighten to 10 later |
| S-16-V2 | Fee-quote rate limit | 60/min per IP (SEC §11) | general `/api/v1` 300/min | Quote endpoint is read-only and cheap; no dedicated limiter wired. **Action:** attach `apiRateLimiter`-style dedicated limiter if abuse appears |
| S-16-V3 | Public branch list not filtered to `ACTIVE` | "Active branches" (API §3.2) | all branches returned | Deliberate: a `{status:'ACTIVE'}` query hides pre-`status` legacy documents until the backfill migration is approved (`open-questions.md` §12.2). Locked in by test. Booking/operator paths **do** enforce ACTIVE |
| S-16-V4 | No automated browser/console security smoke | — | code review only | No browser available in this environment; listed as a manual pre-launch step |

## 2. Area-by-area verdicts (checklist evidence)

| Area | Verdict | Evidence |
|---|---|---|
| Authentication bypass | ✅ secure | Every protected route runs `requireAuthenticated` = session resolution + **fresh DB user read** (`auth.ts`); expired/forged/absent sessions → 401 (tested). Route-level sweeps cover all admin/operator/reports endpoints |
| Broken access control / IDOR | ✅ secure | Resource scope derived from session only; out-of-scope → **404 not 403** (`assertCustomerOwnership`, `assertOperatorBranchAccess`); foreign-parcel/timeline/payment reads tested 404 |
| Customer → other customer's data | ✅ secure | `customerId` always server-derived; list filters + detail + timeline + payment status all tested |
| Operator → other branch | ✅ secure | `requireOperatorBranchScope` reads `users.branchId` from DB (never request); "never returns parcels from unrelated branches" test; wrong-branch transitions 409/404 |
| Privilege escalation | ✅ secure | Role never accepted from any client input; sign-up privileged fields rejected; profile `.strict()` rejects `role`/`accountStatus` (new test); no role-change endpoint; staff Google sign-in blocked; `POST /admin/admins` requires ADMIN |
| Mass assignment | ✅ secure | Zod `.strict()` on all bodies; booking refuses client price/`customerId`/status (tested); branch edit cannot flip status through the edit body (tested) |
| Input validation / injection | ✅ secure | Strict schemas everywhere; `hasMongoOperatorKeys` rejects `$`/dotted keys recursively on body/params/query; all 6 `$regex` usages escape user input (`escapeRegex`); fee quote rejects mixed input |
| NoSQL injection | ✅ secure | As above + enums for every filter; query params never become query operators |
| XSS | ✅ secure | React auto-escaping; **zero** `dangerouslySetInnerHTML`; no raw HTML rendering; API returns JSON only |
| CSRF / trusted origins | ✅ secure | `SameSite=Lax` + HttpOnly cookies, Better Auth `trustedOrigins`, plus explicit `originCheck` middleware on POST/PUT/PATCH/DELETE against the `CORS_ORIGINS`/`FRONTEND_URL` allow-list (403 tested, incl. disallowed origin) |
| CORS | ✅ secure | explicit origin array, `credentials: true`, never `*`; disallowed origin tested |
| Rate limiting | ✅ secure (now tested) | `/api/auth/*`: 20/min state-changing, 120/min GET; `/api/v1`: 300/min; operator actions 120/min **per user id**; payment/COD 20/min per user; webhooks 120/min; draft-8 headers; `trust proxy=1`. Test-env budgets raised so suites are not throttled |
| Session expiry & deactivation | ✅ secure | expiry tested; suspension revokes sessions immediately + `requireActiveUser` re-checks status per request (403 `ACCOUNT_INACTIVE` + cookie clear); deactivation revocation tested for operator & customer |
| Sensitive data exposure | ✅ secure | `toSafeUserDto` strips credentials; payment/event DTOs exclude `sessionKey`/`validationId`/raw gateway payloads; error handler returns generic 500 (stacks only logged); request logs carry method/path/status/latency/requestId only — no bodies, cookies or auth headers |
| Public tracking leakage | ✅ n/a today | The public tracking endpoint does not exist (TRK-01 missing), so nothing can leak; the owner timeline omits actor/notes/`locationText` (tested). When built, enforce the §6.1 allow-list + the TRK-04 key-set test |
| Payment callback signature/verification | ✅ secure | Success is **only** established by server-side `validationserverAPI`/`merchantTransIDvalidationAPI` calls with stored store credentials; callback payload never trusted; identity + amount + currency must match (`verifiedTransactionMatches`); invalid validation → recorded failure, no `PAID` (tested) |
| Payment replay / duplicates | ✅ secure | `providerEventId` = SHA-256 of (type + sorted payload); finalized-event check short-circuits duplicates; `Idempotency-Key` on initiation; partial unique indexes on `(parcelId, kind)=PAID`, `transactionId`, `idempotencyKey`, `validationId`; second-paid-attempt → `REFUND_PENDING` (all tested) |
| COD manipulation | ✅ secure | Collection amount is client-supplied but only accepted as `≥ amountDue` server-stored due; short → 400; duplicate → 409; wrong branch → 404; only while `OUT_FOR_DELIVERY`; amount stored as due + collected (change not revenue) — tested |
| CSV formula injection | ✅ secure | `sanitizeCsvCell` prefixes `'` for `= + - @ \t \r`, then quotes/escapes; unit + integration tested (Stage 15) |
| Security headers / cookies | ✅ secure | `helmet()` global (CSP, nosniff, frame options, Referrer-Policy, HSTS), `x-powered-by` removed (tested), cookies `httpOnly` + `sameSite=lax` + `secure` in production |
| Secrets committed/exposed | ✅ clean | `.env` files git-ignored (`.gitignore` + per-package); only `.env.example` templates tracked; **scan of all 29 commits** found no env/key/secret file ever added; no hardcoded credentials in `src/`; API env read exclusively through `config/env.ts`; only `NEXT_PUBLIC_*` (non-secret) vars reach the client bundle; production refuses to start without `BETTER_AUTH_SECRET` (≥32 chars), `BETTER_AUTH_URL`, `FRONTEND_URL` |
| Enumeration | ✅ acceptable | 404 for unknown tracking/branch/payment lookups; login returns a generic credential error (Better Auth default); no user-directory endpoints are public |

## 3. Threat-model spot checks (security-plan §3 highlights)

- **T-forged payment / late payment / amount tampering:** verified server-side only — tested (mismatch, invalid validation, replay).
- **T-stale session after suspension:** per-request fresh read + revocation — tested.
- **T-history mutation:** `TrackingHistory` model rejects every update/delete path; `payment_events` only allows the guarded processing-status update — model-tested without a DB.
- **T-admin lockout:** last-admin protection — tested.
- **T-branch lifecycle:** inactive branch blocks operator actions and new bookings — tested.
- **T-secret leakage:** no gateway secrets/session keys in any DTO; gateway credentials only server-side env.

## 4. Residual risks (accepted, tracked)

1. **No MFA / admin IP allow-list** — Q-26 (post-launch recommendation in `security-plan.md` §16).
2. **No external penetration test** — Q-28; this audit is internal.
3. **In-memory rate-limit store** — correct for a single instance; a shared store is required before horizontal scaling (documented in `security-plan.md` §11).
4. **Password policy** stops at Better Auth's minimum length; no common-password blocklist (AUTH-17 partial).
5. **Reset-token flows absent** (Q-20) — nothing to exploit today, but a Must have before launch.
6. **Logging/alerting on 401/403/404 spikes and IPN failures** (SEC §13) not configured — depends on hosting/monitoring setup.
7. **TLS/HSTS enforcement** depends on the reverse proxy configuration not yet provisioned (see `production-readiness.md`).

## 5. Test evidence added in Stage 16

`api/tests/security-boundaries.test.ts` — 7 tests: public branch endpoints (auth-free access, normalisation, 404 envelope), profile mass-assignment, admin provisioning (credential-free response, role sweep, payload validation), rate-limit 429 envelope + headers + persistence. Full suite: **208/208 green** together with the pre-existing RBAC/IDOR/payment/history suites.
