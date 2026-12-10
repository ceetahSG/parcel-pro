# Vercel Two-Project Deployment Setup — Stage 17B

**Date:** 2026-12-10 · **Stage:** deployment preparation (pre-deploy)
**Predecessor:** [vercel-deployment-audit.md](./vercel-deployment-audit.md) (Stage 17A, verdict **READY WITH CHANGES**, changes C1–C6)
**Constraint honoured:** nothing was deployed, no Vercel project was created, no GitHub change was made, no production data was touched, and no secret appears in this document or in any `.env.example`.

The plan: **two independent Vercel projects from this one repository** — `client/` (Next.js web) and `api/` (Express API) — on one custom parent domain (`www` + `api` subdomains), so Better Auth's `SameSite=Lax` session cookie stays *same-site*.

---

## 1. Repository structure & two-project readiness

```
parcel-pro-fullstack/          ← Git repository (single repo, branch main)
├── client/                    ← Vercel project #1 root directory (Next.js 16.5)
│   ├── package.json           ← own lockfile; no dependency on api/
│   ├── next.config.ts         ← dev proxy only; production rewrites intentionally empty
│   └── .env.example           ← placeholders, updated for split origin
├── api/                       ← Vercel project #2 root directory (Express 5 + TS)
│   ├── package.json           ← own lockfile; no dependency on client/
│   ├── src/app.ts             ← shared Express app (default export)
│   ├── src/index.ts           ← NEW: serverless entry (export default app)
│   ├── src/server.ts          ← local/long-running entry only (npm run dev/start)
│   └── .env.example           ← placeholders, updated (AUTH_COOKIE_DOMAIN)
├── docs/                      ← planning + audit + this guide (not deployed)
└── (no root package.json, no root vercel.json — by design)
```

| Readiness question | Answer |
|---|---|
| Two independent build roots? | ✅ each folder has its own `package.json`, lockfile and `tsconfig.json`; nothing is shared, nothing is duplicated |
| Root config required? | ❌ none — no root `package.json`, no root `vercel.json` |
| File uploads / local filesystem at runtime? | ❌ none (Stage 17A §1.7) |
| Background jobs / cron / queues / WebSockets? | ❌ none (Stage 17A §1.8). `scripts/seed-admin.ts` stays a local CLI and is never run on Vercel |
| Anything that must move to other hosting? | **Nothing today.** If scheduling is ever added, use Vercel Crons/Queues (Stage 17A C7) |
| Long-running process on Vercel? | ❌ the serverless entry starts no listener; `app.listen` exists only in `src/server.ts`, used locally |

## 2. Frontend readiness (`client/`)

| Item | State |
|---|---|
| Configurable backend URL | ✅ `NEXT_PUBLIC_API_BASE_URL` drives every browser fetch (`api-client.ts`, `auth-client.ts`, `csv-export-button.tsx`) and every server-side fetch (`api-server.ts`, `auth-server.ts`) |
| Hardcoded `localhost` in production code | ✅ **removed.** The three fallback sites now resolve as: production → `NEXT_PUBLIC_API_BASE_URL` only (unset ⇒ explicit throw with an actionable message); development → unchanged dev chain (`API_PROXY_TARGET` → `NEXT_PUBLIC_API_BASE_URL` → `NEXT_PUBLIC_APP_URL` → `localhost:8080/3000`). No `localhost` is reachable in a production build |
| Production build config | ✅ `next build` green twice (plain and with split-origin env). `cacheComponents`, Turbopack CSS rules, React Compiler unchanged |
| `next.config.ts` production behaviour (C5) | ✅ comment rewritten: production rewrites are **intentionally empty** because each project serves its own origin; development keeps the single-origin `/api` proxy. No functional change |
| Cookies | ✅ browser fetches use `credentials: "include"`; the API issues `__Secure-`-prefixed, `SameSite=Lax`, `HttpOnly` cookies. With `AUTH_COOKIE_DOMAIN` (§3) both subdomains are *same-site* — no security downgrade |
| Trusted origins / CSRF | ✅ server side: `FRONTEND_URL` + `TRUSTED_ORIGINS` feed both the CORS allow-list and the `originCheck` middleware; Better Auth `trustedOrigins` includes them |
| OAuth redirect (C4) | ✅ **verified — no code change needed.** `GoogleLoginButton` builds an **absolute** `callbackURL`/`errorCallbackURL` from `window.location.origin` before calling `authClient.signIn.social`, so post-login redirects resolve to the web origin, never the API origin |
| Session checks from server components | ✅ `serverApiRequest`/`getServerSessionState` forward the caller's cookie header to the API origin; the API remains the only enforcement boundary |

## 3. Backend readiness (`api/`)

| Audit change | State | How |
|---|---|---|
| **C1** serverless entry | ✅ | New `api/src/index.ts` does `export default app` — the pattern the official Vercel Express guide detects (`app`/`index`/`server` at root or `src/`). No listener, no startup side effects |
| **C1** instance startup | ✅ | New `api/src/middlewares/instanceReady.ts` memoizes `connectDB()` + `initializeAuth()` as one per-instance promise; mounted in `app.ts` **only when `VERCEL` is set**, right after `requestId` so error envelopes keep their `requestId`. Failed cold starts are cleared so the next request retries; `/health` is exempt (liveness answers in ~10 ms even with the DB down, while still kicking initialization for warm-up probes) |
| **C2** connect memoization | ✅ | `db.ts` now memoizes the **connect promise** (not just `readyState === 1`), resets it on failure and on `disconnected`, and sets **`maxPoolSize: 10`** so scaled-out instances cannot exhaust Atlas |
| **C3** cross-subdomain cookie | ✅ | New optional `AUTH_COOKIE_DOMAIN` env → `advanced.crossSubDomainCookies: { enabled: true, domain }` in `auth.config.ts` (option verified present in installed better-auth 1.7). `useSecureCookies`/`SameSite=Lax` unchanged |
| **C3** fail-closed validation | ✅ | `env.schema.ts` rejects a malformed `AUTH_COOKIE_DOMAIN`, and in production **requires** it whenever `BETTER_AUTH_URL` and `FRONTEND_URL` are different origins — a split-origin deploy without cookie sharing cannot pass server-side session checks, so it refuses to boot instead |
| **C4** OAuth callback URLs | ✅ verified | Absolute URLs already passed (see §2) — no change |
| **C5** `next.config.ts` note | ✅ | Rewritten for the two-project topology (see §2) |
| **C6** `trust proxy` / `req.ip` | ✅ code ready | `app.set('trust proxy', 1)` already present and the auth rate limiter keys on `req.ip`. **The hop-count can only be proven against Vercel's real `X-Forwarded-For` chain** → preview gate, §7 |
| **C7** warm-up cron | ⏸ optional, not implemented | No route or `vercel.json` added; there is nothing else to warm. Add later if cold starts annoy: `crons: [{ path: "/health", schedule: "*/10 * * * *" }]` in `api/vercel.json` |

**Detection robustness:** Vercel may resolve the entry to `src/app.ts`, `src/index.ts` or `src/server.ts`. All three behave identically under Vercel because the readiness gate lives inside `app.ts` behind the `VERCEL` flag — `index.ts` re-exports the same app, and `server.ts` (listener pattern, also officially supported) performs its own startup. `esbuild` (the transpiler `@vercel/node` uses) was run against `src/index.ts` and resolves the project's `.js`-suffixed TypeScript imports correctly.

**Background jobs:** none exist — nothing requires other hosting (§1).

## 4. Configuration files

**No `vercel.json` was added to either project, and no root config exists** — the official Express guide is explicitly zero-config ("you don't set a build command or output directory"), and Next.js is auto-detected from `client/package.json`.

Files created/changed in this stage:

| File | Change |
|---|---|
| `api/src/index.ts` | **new** — serverless entry (`export default app`) |
| `api/src/middlewares/instanceReady.ts` | **new** — memoized per-instance startup gate |
| `api/src/app.ts` | mount the gate when `VERCEL` is set |
| `api/src/config/db.ts` | promise memoization + `maxPoolSize: 10` (C2) |
| `api/src/config/env.schema.ts` | `AUTH_COOKIE_DOMAIN` parse/validate/require (C3) |
| `api/src/modules/auth/auth.config.ts` | `crossSubDomainCookies` (C3) |
| `api/tests/env.test.ts` | +5 tests (split-origin requirement, malformed domain, matching origins) |
| `api/tests/serverless-entry.test.ts` | **new** — locks the default-export detection contract |
| `client/src/lib/{api-server,auth-server,auth-client}.ts` | production fail-closed origin resolution; no `localhost` in production |
| `client/next.config.ts` | C5 topology comment |
| `api/.env.example`, `client/.env.example` | placeholders + split-origin guidance |

## 5. Environment variables (placeholders only — no secrets)

`.env.example` files are the canonical templates; `.env` files are git-ignored. Generate the secret locally with `openssl rand -base64 48` and paste it **only** into the Vercel dashboard.

### Project `parcel-pro-web` (Root Directory `client`)

| Variable | Example / notes | Required |
|---|---|---|
| `NEXT_PUBLIC_APP_URL` | `https://www.example.com` | ✅ production |
| `NEXT_PUBLIC_API_BASE_URL` | `https://api.example.com` | ✅ production (split origin; build **and** runtime) |
| `API_PROXY_TARGET` | *leave unset* | dev only — ignored in production by design |

### Project `parcel-pro-api` (Root Directory `api`)

| Variable | Example / notes | Required |
|---|---|---|
| `NODE_ENV` | `production` | ✅ pin explicitly (Vercel normally sets it; pinning guarantees the fail-closed validation runs) |
| `DATABASE_URL` | MongoDB Atlas connection string (SRV) | ✅ |
| `DATABASE_NAME` | `parcel-pro` | ✅ |
| `BETTER_AUTH_SECRET` | ≥ 32 chars, `openssl rand -base64 48` | ✅ production |
| `BETTER_AUTH_URL` | `https://api.example.com` | ✅ production |
| `FRONTEND_URL` | `https://www.example.com` | ✅ production |
| `AUTH_COOKIE_DOMAIN` | `example.com` (bare parent domain) | ✅ production whenever the two origins differ |
| `LOG_LEVEL` | `info` (default) | optional |
| `TRUSTED_ORIGINS` | extra comma-separated origins | optional |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | empty = Google sign-in disabled | optional |
| `SSLCOMMERZ_MODE` / `SSLCOMMERZ_STORE_ID` / `SSLCOMMERZ_STORE_PASSWORD` / `API_PUBLIC_URL` | payments; `API_PUBLIC_URL` = `https://api.example.com` | required together for payments |
| `PORT` | not used on Vercel (function platform) | local only |
| `INITIAL_ADMIN_*` | local `npm run seed:admin` only — **never set on Vercel** | local only |

**Fail-closed behaviour (verified):** starting a production build without `BETTER_AUTH_SECRET`/`BETTER_AUTH_URL`/`FRONTEND_URL` exits `1` with `Invalid environment configuration: …`; a split-origin production without `AUTH_COOKIE_DOMAIN` fails the same way; a production web build without `NEXT_PUBLIC_API_BASE_URL` throws an actionable error instead of silently calling `localhost`.

## 6. Test results

All gates run in this repository on 2026-12-10:

| Gate | Result |
|---|---|
| `api`: `npm test` | ✅ **226/226** (29 suites; +5 env tests, +1 entry-contract test) |
| `api`: `npm run type-check` / `npm run lint` / `npm run build` | ✅ green; `dist/index.js` emitted |
| `client`: `npx next typegen` / `npm run lint` / `npm run type-check` | ✅ green |
| `client`: `npm test` | ✅ **102/102** (30 suites) |
| `client`: `npm run build` (plain) | ✅ production build green |
| `client`: `npm run build` (split-origin env) | ✅ production build green with `NEXT_PUBLIC_API_BASE_URL` injected as Vercel would |
| `npm audit` (both projects) | ✅ **0 vulnerabilities** |
| esbuild bundle of `api/src/index.ts` | ✅ `.js`-suffixed TS imports resolve (Vercel transpiler path) |

**Local production-like run (no deployment):**

- API served exactly as Vercel would invoke it (`NODE_ENV=production`, `VERCEL=1`, `dist/index.js` as the request handler, no listener): `GET /health` → **200 in 10 ms** (liveness exempt from the gate); gated routes → **503** with the standard error envelope + `requestId` when the database is unreachable; each failure was logged and retried on the next request (memo reset works).
- Frontend `next start` (production) against that API: `/` → **200**, `/login` → **200**, `/track?trackingId=PP-TEST01` → **200**; the API log shows **exactly two** startup attempts matching the two server-side fetches (`/api/v1/auth/config` from `/login`, `/api/v1/public/track/…` from `/track`), and the rendered track page shows the classified failure state — **frontend ↔ backend communication proven over real HTTP**.
- Fail-closed boot: `NODE_ENV=production node dist/server.js` without required env → **exit 1** with the validation message.

**Tests impossible without external services/credentials (not run):**

1. Any MongoDB-backed flow (sign-in, register, session, RBAC, dashboard, booking, tracking *success* path, reports, payments) — requires a real database; no DB was started or written to per instructions.
2. Google OAuth round-trip — requires Google credentials and a deployed callback URI.
3. SSLCommerz payment/IPN round-trip — requires store credentials and the gateway's callback reachability.
4. Vercel-only behaviours: real Express entry detection in Vercel's build, `req.ip` behind Vercel's `X-Forwarded-For` (C6), real cookie `Domain=`/`__Secure-` flags in a browser across subdomains, Fluid-concurrency/rate-limit semantics, cold-start timings, cron warm-up (C7) — **preview gates in §7.**

## 7. Manual steps (all performed by you — none were performed here)

1. **Vercel account** → *Add New → Project → Import this Git repository* → create **two** projects with the settings in §8 (do not accept the default single-project import).
2. **Custom domain:** register/point a parent domain; add `www` → web project and `api` → API project (DNS `A`/`CNAME` as Vercel shows). Both must sit under the **same parent domain** — this is a prerequisite for cookie sharing, not a nicety (Stage 17A §5).
3. **Environment variables:** enter the tables in §5 into both projects (Production + Preview). Generate `BETTER_AUTH_SECRET` yourself; never commit it.
4. **MongoDB Atlas:** create a DB user, set network access (Vercel IPs or the Atlas↔Vercel integration), region close to Vercel's `iad1`, and paste the SRV string as `DATABASE_URL`.
5. **Deploy the API project first** and run the Stage 17A §7 preview gate: `/health`, `/health/ready`, `/api/v1/health`, `/api/v1/public/branches`, one sign-in (check cookie flags: `__Secure-`, `Domain=<parent>`), a 429 under the auth limiter with the correct `req.ip` (**C6 verification**). If Express detection fails, stop and fix the entry before continuing.
6. **Deploy the web project** with `NEXT_PUBLIC_API_BASE_URL` set; run the Stage 17A §8 gate: landing, register/login/logout, cross-subdomain cookie accepted by server components, role dashboards, Google OAuth callback landing on `www` (C4), `originCheck` rejecting a forged origin.
7. **Google Cloud Console:** add the redirect URI `https://api.<your-domain>/api/auth/callback/google`.
8. **SSLCommerz:** set `API_PUBLIC_URL` and the IPN URL to the API origin; stay in sandbox first.
9. **Seed the initial admin locally** (`cd api && npm run seed:admin`) — never on Vercel.
10. **Preview limitation (known):** two `*.vercel.app` hosts cannot share a `Domain` cookie, so cross-project auth in *preview* is not functional (Stage 17A §5). Set any valid bare domain (e.g. `vercel.app`) as `AUTH_COOKIE_DOMAIN` in Preview only so the API boots; verify auth end-to-end on the production domain in step 6.
11. **Optional later:** warm-up cron (C7), log drain/Sentry (runtime logs retain 1 h on Hobby), branch protection/CI (R-4).

## 8. Exact Vercel project settings

### Project A — web (`parcel-pro-web`)

| Setting | Value |
|---|---|
| Framework Preset | **Next.js** (auto-detected from `client/package.json`) |
| Root Directory | **`client`** |
| Build Command | `npm run build` (default) |
| Install Command | `npm install` (default; lockfile present) |
| Output Directory | `.next` (default) |
| Node.js Version | default (Node ≥ 20; Next 16 requires it) |
| Region | `iad1` (align with Atlas) |
| Environment | Production + Preview: `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_API_BASE_URL` (tables §5). **Do not** set `API_PROXY_TARGET` |
| Domains | `www.<parent-domain>` (production), preview `*.vercel.app` |
| Git | deploy on push to `main` (both projects share the repo) |

### Project B — API (`parcel-pro-api`)

| Setting | Value |
|---|---|
| Framework Preset | **Other / Express** — auto-detected (zero-config); entry resolves to `src/index.ts` (`export default app`) |
| Root Directory | **`api`** |
| Build Command | **leave empty/default** — per the official guide no build command or output directory is configured; Vercel transpiles the TypeScript entry itself (verified locally with esbuild). If the dashboard pre-fills `npm run build`, it is harmless (`tsc` is green and `dist/` is unused by the function) |
| Install Command | `npm install` (default; lockfile present) |
| Output Directory | none (serverless function, not a static site) |
| Node.js Version | default (Node ≥ 20) |
| Region | `iad1` — **same as the web project and Atlas** |
| Environment | Production + Preview: tables in §5 (`NODE_ENV=production` pinned; `AUTH_COOKIE_DOMAIN` in Production, placeholder in Preview — §7.10) |
| Domains | `api.<parent-domain>` (production) |
| Crons | none (C7 optional, future: `GET /health` every 10 min) |

**What was deliberately not done:** no deployment, no Vercel project creation, no GitHub push, no DNS change, no database touched, no root configuration, no duplicated dependencies.
