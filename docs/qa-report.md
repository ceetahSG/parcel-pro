# QA Report — Stage 16 Full-System Test Pass

**Date:** 2026-12-10 · **Scope:** entire system (API + web client + docs) · **Method:** code inspection plus the executed automated suites. Every result below was actually run; nothing is inferred from page/API existence.

## 1. Test execution results (all executed Stage 16)

| Check | Command | Result |
|---|---|---|
| API tests | `cd api && npm test` | **208/208 pass, 27 suites** (+7 new) |
| API type-check | `cd api && npm run type-check` | 0 errors (src + tests tsconfigs) |
| API lint | `cd api && npm run lint` | 0 errors |
| Client tests | `cd client && npm test` | **89/89 pass** |
| Client type-check | `cd client && npm run type-check` | 0 errors |
| Client lint | `cd client && npm run lint` | 0 errors |
| Client production build | `cd client && npm run build` | ✅ compiles; all 21 routes generated |
| Dependency audit (API) | `cd api && npm audit` | **0 vulnerabilities** |
| Dependency audit (Client) | `cd client && npm audit` | **0 vulnerabilities** |
| Secret scan | `git log --all --diff-filter=A` filename scan | no `.env`/key/secret file ever committed; `api/.env` + `client/.env` git-ignored |

New in Stage 16: `api/tests/security-boundaries.test.ts` (7 tests — §5 below).

## 2. End-to-end workflow results

Each workflow step maps to an executed test (or is flagged as unavailable). No step is claimed working merely because a route exists.

### Customer workflow

| Step | Result | Evidence |
|---|---|---|
| 1. Register + log in | ✅ | `auth.test.ts` — sign-up normalises phone, sets HttpOnly cookie, forces `CUSTOMER`; login/session/logout; expired session rejected |
| 2. View branches + calculate charge | ✅ (live DB) / ⛔ live | `pricing.test.ts` (40+ cases) + **new** public-branch tests; live fee quote returns `503` until the pricing rule is seeded (Q-01/02/04) |
| 3. Book a parcel | ✅ | `parcel.test.ts` — 201 + envelope, idempotency replay/conflict, server-owned fields, COD rules, unique tracking ID |
| 4. Prepaid payment or COD | ✅ | `payment.test.ts` — gateway session created server-side, validated callback, amount/currency match; COD chosen at booking |
| 5. View parcel detail | ✅ | owner detail without internal fields; foreign parcel → 404 |
| 6. Track movement | ✅ (owner timeline) | `GET /parcels/:id/tracking` oldest-first, actor/notes excluded; **public** tracking endpoint does not exist (TRK-01 missing) |
| 7. Attempt cancellation | ❌ unavailable | `POST /parcels/:id/cancel` is intentionally not registered (`parcel.route.ts`); no cancel UI |

### Operator workflow

| Step | Result | Evidence |
|---|---|---|
| 1. Log in | ✅ | `auth.test.ts` |
| 2. View assigned branch | ✅ | `operator.test.ts` — branch-scoped dashboard; unassigned/inactive-branch operators rejected |
| 3. Receive eligible parcel | ✅ | `BOOKED → RECEIVED_AT_ORIGIN`, branch precondition enforced |
| 4. Dispatch | ✅ | `RECEIVED_AT_ORIGIN → IN_TRANSIT`, `currentBranchId=null`, from/to recorded |
| 5. Receive incoming | ✅ | destination operator only; wrong branch → 404/409 |
| 6. Out for delivery | ✅ | incl. same-branch shortcut path |
| 7. Complete delivery / record failure | ✅ | delivery requires `PAID`; failure needs enum reason, attempts+1 |
| 8. Retry failed delivery | ✅ | `DELIVERY_FAILED → OUT_FOR_DELIVERY` without inflating attempts |
| 9. Collect COD before COD delivery | ✅ | `payment.test.ts` — OFD-only, ≥ due, duplicate rejected, wrong branch rejected |

Cross-cutting: duplicate transitions → 409 with exactly one history row; **two concurrent receive-origin requests → exactly one winner**; unrelated branches never visible.

### Admin workflow

| Step | Result | Evidence |
|---|---|---|
| 1. Log in | ✅ | `auth.test.ts` |
| 2. Create/manage branches | ✅ | `admin.test.ts` — create (code normalised, duplicates 409), edit without status flip, activate/inactivate |
| 3. Create/assign operators | ✅ | create with active branch; branch change; deactivation revokes session immediately |
| 4. Manage customer accounts | ✅ | suspend/deactivate/reactivate with reason; last-admin protected; sessions revoked |
| 5. Inspect parcels & payments | ✅ | list/search/filter/paginate; parcel detail with append-only timeline; payments read-only (no write endpoints) |
| 6. Analytics + report exports | ✅ | `reports.test.ts` — KPIs, branch performance, payment summaries (no double counting), CSV exports incl. 5,000-row streaming, report↔dashboard agreement |

### Workflow rules verified as approved (not assumed)

- Money never enters through client input (booking price, COD collection amounts server-derived).
- `DELIVERED` strictly requires `paymentStatus = PAID`; failed delivery never mints a payment.
- Only gateway validation can mark `PAID`; repeated/forged callbacks are deduped or rejected.
- Role/branch scope enforced server-side on every request (sweeps over every admin/operator/reports endpoint).

## 3. Issues discovered and fixed

| # | Severity | Issue | Fix |
|---|---|---|---|
| 1 | Functional (UI) | `admin/page.tsx` rendered account creation dates with `toLocaleDateString("en-GB")` — **browser-local timezone**, so users outside Asia/Dhaka could see the wrong day (DATA-03 requires Dhaka display) | now `formatDhakaDate()` (Asia/Dhaka) |
| 2 | Functional (UI) | `booking-form.tsx` estimated-delivery date rendered in browser-local timezone (same defect class) | now `formatDhakaDate()` |
| 3 | Test gap | Public branch endpoints (`GET /public/branches`, `/public/branches/:code`) had **zero tests** | 2 tests added (list shape/sort/auth-free, case normalisation + 404 envelope) |
| 4 | Test gap | `POST /admin/admins` (live since the auth stage) was **undocumented and untested** | documented as API §5.18 + §3.5 row; 3 tests (admin 201 w/o credential leak, role rejection sweep, payload validation) |
| 5 | Test gap | Rate limiting had no automated test — explicitly listed as a known gap in `security-plan.md` §17.1 | 429 `RATE_LIMITED` envelope + draft-8 headers + persistence test added |
| 6 | Test gap | Profile mass-assignment on `PATCH /me` (privileged fields) untested | test added: 400 + role unchanged |
| 7 | Doc drift | `docs/README.md` "Current implementation status" still described Stage-8-era state (2026-12-06) | refreshed (see §7) |

**Investigated and rejected (no fix, evidence-based):**

- `GET /public/branches` suspected of serialising an unawaited Mongoose Query — the controller `await`s it; a live probe only failed because no database runs in this environment. Works with a DB; now covered by mocked-model tests.
- Public list includes `INACTIVE` branches — **documented decision** (`open-questions.md` §12.2): a `{status:'ACTIVE'}` filter would hide pre-`status` legacy documents until the backfill migration is approved. Locked in by test with a comment.

## 4. Frontend quality audit

| Area | Verdict |
|---|---|
| Navigation/links | ✅ every `href`/nav entry resolves to an existing route (admin 6, operator 3, customer 4 + shared) |
| Role redirects | ✅ `proxy.ts` optimistic cookie redirect; authoritative checks in server components (`requireServerAuth`) and API; `/dashboard` is a role dispatcher |
| Loading/empty/error states | ✅ present on dashboard/list/report pages (skeletons, `ApiClientError` alerts with requestId, empty copy) |
| Form validation | ✅ client-side validation before submit + server `details` rendered (login, register, booking, date ranges) |
| Mobile responsiveness | ✅ overflow-x tables, responsive grids, wrapping nav — spot-checked in code (no browser smoke available) |
| Accessibility basics | ✅ labelled inputs (`htmlFor`/`aria-label`), alt text, keyboard-reachable controls — spot-checked; no full WCAG audit |
| Duplicate/dead code | ✅ no duplicate component families found; report browsers reuse `SummaryCard`, `FilterSelect`, `AdminPagination` |
| `dangerouslySetInnerHTML` | ✅ zero occurrences (XSS surface closed) |
| Timezone/currency | ⚠️ **2 defects found and fixed** (§3); money always via integer-poisha helpers (`formatMoney`/`formatShortBdt`) |
| Console errors / network waste | ⚠️ not verifiable without a browser in this environment — recorded as a manual pre-launch smoke item (`production-readiness.md`) |

## 5. New tests (Stage 16) — `api/tests/security-boundaries.test.ts`

1. Public branch list without authentication (shape, name sort, no credential fields).
2. Branch code case normalisation + unknown code → 404 envelope with `requestId`.
3. `PATCH /me` mass assignment of `role`/`accountStatus`/`branchId` → 400, role unchanged.
4. Admin provisions a second admin: 201, normalised email, **no password material in the raw response**.
5. Non-admin provisioning sweep: anonymous → 401, customer → 403, operator → 403.
6. Admin provisioning payload validation → 400 with field details.
7. Auth rate limiter eventually returns 429 with `RATE_LIMITED` envelope + draft-8 `RateLimit-*` headers, and stays limited within the window.

## 6. API & error-handling audit (summary)

- **Consistency:** all business responses use `{success,data,requestId,meta?}` / `{success:false,error:{code,message,details?},requestId}` — verified in `error-handling.test.ts` and every suite.
- **Status codes:** 400 validation (Zod details), 401 unauthenticated, 403 role/origin, 404 missing **and** scope-hidden (no existence leak), 409 conflicts, 413 body limit, 429 rate limit, 500 generic, 502/503 gateway/config — all exercised.
- **Stack traces:** unknown errors log server-side with stack, client receives generic `INTERNAL_ERROR` (tested).
- **Invalid IDs:** Mongoose `CastError` → 400 `INVALID_ID` (handled centrally).
- **Pagination:** `limit` capped (100 general / 50 operator), `page ≥ 1`, `meta` echoed (tested).
- **DB/gateway failures:** readiness probe 503; fee quote 503 `CONFIGURATION_ERROR`; gateway validation failures → 502/503 so IPN retries; definitive invalid callbacks acked without state change (tested).

## 7. Documentation refreshed

- `docs/README.md` — current implementation status updated to the Stage 16 reality (auth, booking, payments, operator, admin, reports all live; public tracking/cancel/password-reset still absent) with pointers to the four Stage 16 documents.
- `docs/api-design.md` — added `POST /admin/admins` catalogue row and new §5.18 contract.

## 8. Known limitations of this QA pass

- **No real browser run:** console errors, visual responsiveness and interaction flows were reviewed in code, not clicked through. A manual staging smoke is required before launch.
- **No live database:** all API tests run DB-free via the established repository/model seams; MongoDB-specific behaviour (index build, replica-set transactions) is verified by model/index declarations, not execution. A staging smoke against a real DB is required.
- **No load/performance testing** (NFR-04/NFR-07 unmeasured).
- **No external penetration test** (Q-28 open) — the audit is internal code review + automated boundary tests.
