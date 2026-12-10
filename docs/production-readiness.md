# Production Readiness — Stage 16

**Date:** 2026-12-10 · **Status: NOT ready to deploy.** Code quality gates pass (lint/type-check/tests/build all green), but deployment is blocked by data-seeding approvals, missing hosting configuration and open client decisions. This document is the manual runbook; **no deployment was performed in this stage.**

## 1. Required environment variables

Validated at startup by `api/src/config/env.ts` (zod). The API **refuses to start** in production if a required value is missing/invalid.

### API (`api/.env` — template `api/.env.example`)

| Variable | Required in production | Notes |
|---|---|---|
| `NODE_ENV` | ✅ | must be `production` |
| `PORT` | optional | default 8080 |
| `DATABASE_URL` | ✅ | MongoDB connection string; **must be a replica set in production** (transactions; standalone falls back to the documented sequential-write path) |
| `DATABASE_NAME` | optional | default `parcel-pro` |
| `BETTER_AUTH_SECRET` | ✅ | ≥ 32 characters, generated (e.g. `openssl rand -base64 48`) |
| `BETTER_AUTH_URL` | ✅ | public origin of the web app, e.g. `https://parcelpro.example.com` |
| `FRONTEND_URL` | ✅ | same as above (single-origin deployment); drives CORS + payment return URLs |
| `TRUSTED_ORIGINS` | optional | comma-separated extra allowed origins |
| `LOG_LEVEL` | optional | `debug\|info\|warn\|error` (default `info`) |
| `SSLCOMMERZ_MODE` | ✅ for payments | `production` requires store credentials |
| `SSLCOMMERZ_STORE_ID` / `SSLCOMMERZ_STORE_PASSWORD` | ✅ for payments | gateway credentials — sandbox vs live must differ per environment |
| `API_PUBLIC_URL` | ✅ when gateway configured | public API origin used to build `success_url`/`fail_url`/`cancel_url`/`ipn_url` — **must be IPN-reachable from the internet** |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | optional | both or neither; enables Google sign-in |
| `INITIAL_ADMIN_NAME/EMAIL/PASSWORD/PHONE/EMPLOYEE_ID` | seed run only | consumed by `npm run seed:admin`, never by the server |

### Web (`client/.env.local` — template `client/.env.example`)

| Variable | Notes |
|---|---|
| `API_BASE_URL` | backend deployment URL — server-side fetches and the production `/api/*` rewrite target (Stage 17C); required for production builds; no secrets, the browser never receives it |
| `API_PROXY_TARGET` | development only (Next dev proxy) |

**Secrets hygiene (verified):** no `.env`/key file exists in any of the 29 commits; both `.env` files are git-ignored; only `.env.example` templates are tracked.

## 2. Manual deployment steps (runbook)

1. **Provision hosting:** one Linux host (or container platform) with Node 22+, MongoDB replica set (Atlas or self-hosted), TLS certificates, and a reverse proxy (nginx/Caddy) — single origin: `/` → Next.js `next start`, `/api` → Express.
2. **Configure DNS/HTTPS:** `FRONTEND_URL`/`BETTER_AUTH_URL` = final HTTPS origin; enable HSTS at the proxy; WebSocket not required.
3. **Set API env** (§1) and build: `cd api && npm ci && npm run build && npm run type-check && npm run lint && npm test`.
4. **Build web:** `cd client && npm ci && npm run build && npm test && npm run lint && npm run type-check`.
5. **Database migration steps (see §3) — all require approval first.**
6. **Seed the initial admin:** `cd api && INITIAL_ADMIN_* env npm run seed:admin` (one-time CLI; never an HTTP endpoint).
7. **Start:** API `npm start` (`dist/server.js`), web `npm start`; wire a process manager (systemd/PM2) and log shipping.
8. **Post-deploy smoke (manual):** `/health`, `/health/ready`, `/api/v1/health`, public branch list, landing page, register→login→logout, one fee quote + booking (after pricing seed), admin dashboard, one CSV export.
9. **Monitoring:** ship structured JSON logs; alert on 5xx, IPN failures, amount mismatches, DB down (`/health/ready`), backup failures.

## 3. Database migration requirements (all blocked on approval — none executed)

| # | Migration | Why needed | Blocker |
|---|---|---|---|
| M-1 | **Seed the pricing rule** (৳60/৳120/৳20, free 1 kg, `maxWeightGrams`) | Without it every fee quote and booking returns `503 CONFIGURATION_ERROR` | client approval Q-01/Q-02/Q-04 |
| M-2 | **`migrate-branch-fields.ts`** (`scripts/`, dry-run → `--apply`) | normalises legacy branch keys; required before branch-CRUD data is trusted | approval (never run) |
| M-3 | **Branch `status` backfill** | lets the public branch list filter to `ACTIVE` (S-16-V3) and enables the documented `{status,division,district}` index | approval (OQ §12.2) |
| M-4 | **Index creation for production** | production runs `autoIndex:false` (`config/db.ts`); the documented §7 index plan (unique trackingId/branchCode/payment constraints) must be created explicitly and verified before bookings/payments open | **no explicit index script exists yet — must be written + reviewed** (DATA-15) |
| M-5 | **Legacy `users` review** | two pre-migration user documents lack `role`/`accountStatus` (SEC §17.3) | approval |
| M-6 | Optional: `audit_logs` collection, branch `division/location/email` fields | only if ADM-13/ADM-16 are taken up | scope decisions |

No destructive operations are required; all migrations are additive/backfill-style. Never run them against production without a backup.

## 4. Blockers before launch

| Blocker | Impact | Reference |
|---|---|---|
| Pricing rule seed (M-1) | **booking + fee quotes dead in any live env** | Q-01/Q-02/Q-04 |
| SSLCommerz live credentials + IPN-reachable URL | prepaid payments cannot go live | PAY-24, Q-24 |
| Email provider (SPF/DKIM) | password reset (a Must) and staff invite emails impossible | Q-20 |
| Public tracking endpoint (TRK-01) | Must-have customer feature missing | requirements status §7 |
| Customer cancellation route (LIFE-12) | Must-have flow missing; refunds interact with Q-11 | requirements status §5 |
| Admin cancel / refund marking | Q-11 / refund rules | API §5.14 |
| Hosting/domain/backup/monitoring provisioning | NFR-09/SEC-11 | Q-24 |
| CI pipeline (lint/type-check/test/build per PR) | DEP-06; suites exist but run manually | — |
| Rate-limit/store note before scaling | single-instance memory store | SEC §11 |

## 5. Known limitations (accepted for now)

- No Dockerfile/CI config in the repo — deployment is manual (§2).
- OpenAPI document deferred (API-15); `api-design.md` is the contract of record.
- Customer parcel list lacks `search`/`from`/`to`/`sort`; customer payment-history views not built.
- `estimatedDeliveryDate` always null (SLA undecided, Q-08); `PRICE_CHANGED` not enforceable yet (no quote reference in the booking contract).
- Public branch list has no search/pagination and includes inactive branches until M-3 (documented).
- Two documented rate-limit variances (security-audit S-16-V1/V2).
- Browser console/visual smoke and load tests were not executable in this environment (qa-report §8).

## 6. Pre-deployment checklist

- [ ] All §1 env vars set on the target environment; `NODE_ENV=production` startup validation passes
- [ ] Migrations M-1…M-5 approved, run (dry-run first) and verified
- [ ] Explicit index script (M-4) written, reviewed, executed; unique constraints confirmed
- [ ] Initial admin seeded via CLI; password stored in a secret manager
- [ ] TLS + HSTS + reverse proxy routes (`/`, `/api`) verified; `API_PUBLIC_URL` IPN-reachable
- [ ] `npm audit` clean on both packages at deploy time; lockfiles committed
- [ ] Full suites green: API 208/208, client 89/89, lint, type-check, both builds
- [ ] Manual smoke per §2 step 8 (including a real fee quote after M-1)
- [ ] Backups configured with a tested restore (SEC-11)
- [ ] Log shipping + alerting configured (SEC §13)
- [ ] Client sign-off on scope additions (reports/CSV) and open Q-decisions
