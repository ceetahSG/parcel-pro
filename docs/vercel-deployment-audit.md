# Vercel Deployment Compatibility Audit — Stage 17A

**Date:** 2026-12-10 · **Auditor role:** DevOps / platform compatibility review
**Scope:** entire repository (`api/`, `client/`, configuration) against the official Vercel documentation for Next.js and Express.
**Method:** white-box repository inspection plus the official Vercel docs (listed below). No application code was modified, nothing was deployed, and no secrets appear in this document.

**Sources read (official Vercel documentation):**

- Node.js runtime for Vercel Functions — `vercel.com/docs/functions/runtimes/node-js`
- Shipping an Express app on Vercel — `vercel.com/kb/guide/ship-a-express-app-on-vercel`
- Vercel Functions limits — `vercel.com/docs/functions/limitations`
- Configuring function regions — `vercel.com/docs/functions/configuring-functions/region`
- Cron jobs — `vercel.com/docs/schedules/cron-jobs`
- Account limits (Hobby) — `vercel.com/docs/limits/overview`

---

## 1. Compatibility assessment

### 1.1 Next.js frontend — **compatible**

| Item | Finding |
|---|---|
| Framework version | Next.js **16.5.0** (App Router), React 19.3 — first-class Vercel framework support |
| Route inventory | 21 pages; **zero `route.ts` handlers** — the `/api` path namespace is completely free on the web project |
| Middleware | `client/src/proxy.ts` (Next 16 middleware convention) — cookie-presence redirect only; runs at the edge on Vercel ✅ |
| Build features | `cacheComponents`, `reactCompiler`, Turbopack rules — build-time features; `next build` is green locally and Vercel runs the same build |
| Server components | `auth-server.ts` / `api-server.ts` fetch the Express API server-side via `getBackendOrigin()` (reads `API_PROXY_TARGET` → `NEXT_PUBLIC_API_BASE_URL` → `NEXT_PUBLIC_APP_URL`). The split-origin pattern is already anticipated by the code ✅ |
| Client API calls | `api-client.ts` / `auth-client.ts` fall back to `window.location.origin` when `NEXT_PUBLIC_API_BASE_URL` is empty — correct only if `/api` is proxied to Express; **on Vercel the env var must be set** (see §4) |
| Production rewrites | `next.config.ts` returns **no rewrites in production** with the comment *"In production the reverse proxy serves /api/\*"* — there is **no reverse proxy on Vercel**. Under the recommended split-origin architecture this is harmless (each project serves its own `/api`), but the assumption must be re-verified when choosing the architecture (§2) |

### 1.2 Express backend — **compatible with an entry-point change**

- Express **5.3.0** + `helmet` + `cors` + `express-rate-limit` + `mongoose` — all plain Node packages, no native binaries, no `child_process`, no WebSocket server. Bundle is far below the 250 MB function limit.
- Vercel officially supports Express as **a single Vercel Function** with zero configuration: it detects an entry file named `app`, `index`, or `server` at the project root or under `src/`, either exporting the app as default **or** starting it with `app.listen`.
- Our entry is `api/src/server.ts` — it matches the `src/server` name pattern, **but** it only starts a listener after an async `connectDB()` + `initializeAuth()` sequence and never exports the app. The port-listener detection pattern is documented as supported, yet relying on it for a serverless adapter that must handle each invocation independently is fragile. **Required change C1 (§3): a proper default-export entry.**

### 1.3 Backend entry point & server startup architecture — **needs rework**

Current `api/src/server.ts`:

1. `await connectDB()` → 2. `await initializeAuth()` → 3. `app.listen(env.PORT)` → 4. SIGINT/SIGTERM shutdown handlers with `process.exit`.

This is a classic long-running-server lifecycle. On Vercel each function instance must answer requests without a persistent listener; shutdown handlers are irrelevant (harmless). The startup work (DB connect, auth init) must instead be **guaranteed per instance** — best done as a memoized promise invoked before/at the first request (C1/C2).

The rest of the app is already serverless-friendly: `app.ts` is a pure `express()` application with a default export, `getAuth()` lazily initializes when the DB is connected (returns 503 otherwise), and `auth.handler.ts` caches the Better Auth Node handler per instance.

### 1.4 Better Auth session, cookie, origin and callback configuration — **compatible with one config addition**

| Aspect | Current state | Vercel verdict |
|---|---|---|
| Handler | `toNodeHandler(auth)` mounted at `/api/auth/*splat` **before** `express.json()` (raw body) | ✅ Vercel's Node runtime delivers the raw request stream to Express |
| Session storage | MongoDB (via the mongoose connection) — no in-memory session store | ✅ state survives instance recycling; no session affinity needed |
| Cookies | `useSecureCookies: isProduction` → `__Secure-` prefix + `Secure` flag; Better Auth default `SameSite=Lax` | ✅ correct for HTTPS; **but Lax means the cookie is only sent same-site** — the two projects must share a registrable domain (custom domain, §2/§5) |
| `baseURL` | `BETTER_AUTH_URL` (falls back to `FRONTEND_URL`) | must be set to the API's public origin in a split deployment (§5) |
| `trustedOrigins` | built from `baseURL` + configured origins | ✅ web origin must be included (already supported via `FRONTEND_URL`/`CORS_ORIGINS`) |
| CSRF | `originCheck` middleware validates `Origin`/`Referer` against the allow-list; webhooks exempt | ✅ works unchanged cross-origin once the web origin is in the allow-list |
| Google OAuth callback | derived from `baseURL`: `<BETTER_AUTH_URL>/api/auth/callback/google` | ✅ must be registered in Google Cloud Console for the **API** origin (§5) |
| Client | `authClient` with `baseURL` from `NEXT_PUBLIC_API_BASE_URL`, `credentials: "include"` | ✅ split-origin ready |
| Rate limiting | in-memory `express-rate-limit` keyed by `req.ip` (auth) / user id (actions) | ⚠️ per-instance budgets on Vercel — see risk R-4 (§8) |
| Cross-subdomain cookies | **not configured** — installed Better Auth 1.7 does support `advanced.crossSubDomainCookies` (verified in `node_modules/better-auth/dist/cookies/index.mjs`) | **required addition C3** for the recommended two-project architecture |

### 1.5 MongoDB connection lifecycle & reuse — **compatible with hardening**

- Single default connection (`db.ts`: "never open a second one"), `readyState === 1` early-return, `serverSelectionTimeoutMS: 10_000`, `autoIndex: NODE_ENV !== 'production'` ✅.
- **Gap 1:** the `readyState === 1` guard does not protect against two concurrent calls while the driver is *connecting* (`readyState === 2`) — on a cold instance this can race. Serverless entry should memoize the **connect promise**, not just check state (C2).
- **Gap 2:** connection is only established inside `server.ts`'s startup path; a default-export entry must trigger it (C1/C2).
- **Gap 3:** mongoose's default pool (100 connections/instance) is sized for long-lived servers. With Fluid compute scaling instances out, this can exhaust Atlas connections. Cap `maxPoolSize` (≈5–10) (C2).
- Cold-start cost: first request per instance pays DNS + TLS + Atlas handshake (well under the 10 s selection timeout; typically <1 s). `/health/ready` correctly reports DB state.

### 1.6 SSLCommerz callback & payment verification — **compatible**

- Session creation is an **outbound** HTTPS call to the gateway from inside the function ✅ (no inbound requirement).
- All four callback routes are **POST** endpoints under `/api/v1/webhooks/sslcommerz/{ipn,success,fail,cancel}`; `originCheck` explicitly exempts `/api/v1/webhooks/` ✅; a dedicated webhook limiter (120/min) applies ✅.
- Callback URLs are built from `API_PUBLIC_URL` (`payment.gateway.ts:158–171`) — this must be a **publicly reachable HTTPS origin that routes to the Express function** (§7). With the recommended split architecture, the API project's own domain serves them directly — no proxy in the path, which is *more* reliable than today's assumed reverse proxy.
- The `success`/`fail`/`cancel` handlers answer with a **303 redirect to `FRONTEND_URL`** (`payment.controller.ts:83–85`) — a cross-domain browser redirect, which works as-is ✅.
- Server-side validation (`validationserverAPI`/`merchantTransIDvalidationAPI`) is a short outbound call — far within the 300 s function duration ✅.
- IPN retries from the gateway rely on our 5xx-on-transient behavior (documented PAY-11) — unchanged on Vercel ✅.
- Request bodies: gateway POSTs are small; Vercel's 4.5 MB request-body cap is above our own 1 MB `express.json` limit ✅.

### 1.7 File uploads & persistent storage — **none; fully compatible**

- Grep across `api/src`: **zero** `fs`/`node:fs`/`multer`/`formidable`/`busboy` usage; profile pictures are validated URLs only (documented deferral Q-21).
- The logger writes JSON lines to **stdout/stderr only** (no file transport) — Vercel captures runtime logs (1 h retention on Hobby, §8).
- No local cache, no temp files, no `process.chdir`, no reads of local assets at runtime.
- **Consequence:** the filesystem is ephemeral on Vercel and this app never notices ✅. If uploads are ever added (Q-21), they must target Vercel Blob/S3 — never the local disk.

### 1.8 Background jobs, scheduled tasks, long-running processes — **none; fully compatible**

- Only timer in the codebase: the 10 s shutdown watchdog in `server.ts` (irrelevant serverless).
- No `setInterval`, no queue workers, no cron, no WebSockets, no SSE endpoints, no long polling.
- `scripts/seed-admin.ts` is a **local CLI** (run against the DB from a workstation, never on Vercel) ✅.
- If scheduling is ever needed: Vercel Crons are available on **all plans** (up to 100/project on Hobby) and trigger a function route with a `CRON_SECRET` bearer token; durable/multi-step work belongs to Vercel Queues/Workflows.

### 1.9 Environment variables & production configuration — **compatible**

- All configuration flows through `config/env.ts` → zod `env.schema.ts`; nothing else reads `process.env` directly ✅.
- Production requires exactly: `BETTER_AUTH_SECRET` (≥32 chars), `BETTER_AUTH_URL`, `FRONTEND_URL` — the API **refuses to start** without them (fail-closed ✅).
- `import 'dotenv/config'` is harmless when no `.env` file exists (Vercel supplies env vars directly) ✅.
- `PORT` has a default (8080) and is ignored by Vercel — harmless.
- Client exposes only `NEXT_PUBLIC_*` values — no secrets in the browser bundle ✅.
- Env limits: 1000 vars/project/environment, 64 KB total size (Hobby) — far above requirements.
- Note: Vercel sets `NODE_ENV=production` for builds; verify it is present at runtime so the production-required-key check and `useSecureCookies` behave as expected.

### 1.10 CORS, HTTPS and frontend/backend communication — **compatible with configuration**

- HTTPS: Vercel terminates TLS at the edge and serves HTTPS on all domains; `helmet` (incl. HSTS directives) and `Secure` cookies work unchanged ✅.
- CORS: explicit origin allow-list + `credentials: true` — set `CORS_ORIGINS`/`FRONTEND_URL` to the web origin ✅.
- `app.set('trust proxy', 1)` — Express will derive `req.ip` from `X-Forwarded-For`; Vercel sets this header at the edge. **Verify in preview** that `req.ip` is the real client IP (it feeds the auth rate limiter); adjust the trust-hop count if logs show the internal hop (C6).
- Three communication paths, all supported:
  1. Browser → API (`apiFetch`/`authClient`, `NEXT_PUBLIC_API_BASE_URL`, CORS + cookies) — split-origin, same-site via custom-domain subdomains.
  2. Next server → API (server components forward the `cookie` header server-to-server) — plain HTTPS, no CORS involved ✅.
  3. Gateway → API (IPN/browser returns) — direct to the API domain ✅.
- The development-only `/api` rewrite in `next.config.ts` is skipped in production builds (`NODE_ENV === 'production'`) — no conflict with Vercel routing ✅.

---

## 2. Recommended deployment architecture

### Verdict: two Vercel projects from one repository, one custom parent domain

```
                       ┌─────────────────────────────────────────────┐
   Browser ──────────► │ www.example.com   → Vercel project "web"    │
   (same registrable   │   Root Directory: client/   (Next.js 16)    │
    domain, SameSite   │   Pages, proxy.ts edge middleware, CDN       │
    Lax cookies OK)    └──────────────┬──────────────────────────────┘
        │                             │ server-side fetch (cookie forwarded)
        │  XHR + cookie               ▼
        │        ┌──────────────────────────────────────────────┐
        └──────► │ api.example.com  → Vercel project "api"      │
                 │   Root Directory: api/       (Express 5)     │
                 │   ONE function: /api/auth + /api/v1 + health │
                 └──────────────┬───────────────────────────────┘
                                │ MongoDB driver (TLS, pooled)
                                ▼
                 ┌──────────────────────────────────┐
                 │ MongoDB Atlas (replica set)      │
                 │ region ≈ Vercel function region  │
                 └──────────────────────────────────┘

   SSLCommerz ──POST IPN/return──► https://api.example.com/api/v1/webhooks/sslcommerz/*
```

**Why this is the simplest reliable option**

1. **Zero-config Express detection is officially documented** for the API project (entry `src/server` pattern already matches); Next.js on Vercel is first-class. Neither needs custom build plumbing.
2. **One custom parent domain** (`www` + `api` subdomains) keeps the Better Auth `SameSite=Lax` session cookie *same-site*, so auth, CSRF posture and `originCheck` work **without weakening any security control**. Cookies are shared by enabling Better Auth's `crossSubDomainCookies` with `Domain=example.com` (small config addition, C3).
3. **IPN lands directly on the API function** — no reverse proxy or rewrite hop in the payment-callback path.
4. The repo already speaks split-origin: `NEXT_PUBLIC_API_BASE_URL`, `getBackendOrigin()`, CORS allow-list and `credentials: "include"` exist precisely for this layout.

**Alternatives considered**

| Option | Description | Verdict |
|---|---|---|
| **A (recommended)** | Two Vercel projects, `www` + `api` on one parent domain | ✅ documented, minimal changes, preserves all security controls |
| B | One Vercel project hosting Next.js **and** the Express app (root `api/` function + rewrites into it) | ⚠️ single origin (auth simplest) but: monorepo/framework-detection ambiguity, uncertain path-preserving rewrite behaviour into the Express function, Express sources crossing the `client/` build boundary. **Not recommended as a first deployment**; revisit later with a proof-in-preview |
| C | Same-origin edge proxy: Next.js **external rewrite** `www/api/*` → `api.*` | ⚠️ proxied requests capped at **120 s**, and Google OAuth's browser callback still hits the API domain directly (cookie would not come back to `www`) — requires cross-subdomain cookies anyway. No advantage over A |
| D | Non-Vercel host (VPS/Render/Fly) running `server.ts` as-is | ✅ zero code changes, but forfeits Vercel's CDN/preview workflow — only if Hobby limits (§8) become blocking |

**Preview environments:** two `*.vercel.app` preview domains cannot reliably share cookies (public-suffix restrictions on `*.vercel.app`). Plan for: custom-domain previews, or a preview-only `SameSite=None` cookie fallback (a documented, preview-scoped relaxation — production keeps `SameSite=Lax`). Verify during step 9 of §9.

---

## 3. Required code changes

> These are *required for Vercel*; none were made during this audit (audit-only stage). Each is small, additive, and does not weaken any control from `security-plan.md`.

| ID | Change | Where | Why |
|---|---|---|---|
| **C1** | Add a serverless entry (e.g. `api/src/index.ts`) that `export default app` and ensures the DB is connected — while keeping `src/server.ts` for local/long-running use | new file + `package.json` (`main`/entry note) | Vercel's Express detection wants a default export; the current entry only listens on a port after async startup |
| **C2** | Memoize the Mongo connect **promise** (module scope; concurrent-safe, replaces the `readyState === 1`-only guard) and set `maxPoolSize: 5–10` in `mongoose.connect` options | `src/config/db.ts` | Serverless cold-start races; Atlas connection exhaustion when instances scale out |
| **C3** | Enable Better Auth `advanced.crossSubDomainCookies: { enabled, domain }` driven by a new optional env var (e.g. `AUTH_COOKIE_DOMAIN`, e.g. `example.com`); keep `useSecureCookies: isProduction` | `src/modules/auth/auth.config.ts` + `env.schema.ts` | Lets the `www` and `api` subdomains share the `SameSite=Lax` session cookie (verified supported by installed better-auth 1.7) |
| **C4** | Set `NEXT_PUBLIC_API_BASE_URL` for the web project (no code change) **and verify** post-Google-login redirects: if Better Auth resolves relative `callbackURL` (`/dashboard`) against `baseURL` (the API origin), pass **absolute** callback URLs from the login/register/Google buttons or add a small root redirect on the API domain | `client/src/components/auth/*` (only if verification fails) | Split origin: relative redirects could otherwise land users on the API domain, which has no pages |
| **C5** | Revisit the `next.config.ts` production comment/behaviour: with Option A each project serves its own `/api`, so the "reverse proxy" assumption becomes obsolete — document the chosen topology (no functional change needed under Option A) | `client/next.config.ts` | Prevents a future misconfiguration where production expects an external `/api` proxy |
| **C6** | Verify `req.ip` behind Vercel's `X-Forwarded-For` in a preview (log one request through the auth limiter); adjust `trust proxy` hop count only if wrong | `src/app.ts` | The auth rate limiter is keyed by IP — a wrong `req.ip` collapses all clients into one bucket (or defeats per-IP limiting) |
| **C7** | *(optional)* Add a Vercel Cron warm-up (`GET /health`, e.g. every 10 min) and/or an external log drain/Sentry | `vercel.json` (api project) | Reduces cold-start latency; Hobby runtime-log retention is only 1 hour |

**Explicitly not required:** no changes to routes, RBAC, validation, payment verification, rate-limit values, cookie flags, or any other security control. No Docker/CI work is needed for Vercel (a Git integration is enough; CI remains a separate gap — DEP-06).

---

## 4. Environment variables required

Values are placeholders — **no secrets are recorded here**. Set them in Vercel project settings (mark secret ones as Sensitive).

### Vercel project **api** (Root Directory `api/`)

| Variable | Example / notes |
|---|---|
| `NODE_ENV` | `production` (Vercel normally sets this — verify at runtime) |
| `DATABASE_URL` | Atlas connection string (TLS) — *sensitive* |
| `DATABASE_NAME` | e.g. `parcel-pro` |
| `BETTER_AUTH_SECRET` | ≥32 random chars (e.g. `openssl rand -base64 48`) — *sensitive* |
| `BETTER_AUTH_URL` | `https://api.example.com` (the API's public origin — see §5) |
| `FRONTEND_URL` | `https://www.example.com` |
| `CORS_ORIGINS` | `https://www.example.com` (comma-separated if more) |
| `AUTH_COOKIE_DOMAIN` | `example.com` — **new, from C3** |
| `LOG_LEVEL` | `info` |
| `API_PUBLIC_URL` | `https://api.example.com` (payment callback base — §7) |
| `SSLCOMMERZ_MODE` | `sandbox` first, `production` at go-live |
| `SSLCOMMERZ_STORE_ID` / `SSLCOMMERZ_STORE_PASSWORD` | gateway credentials — *sensitive* |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | optional, both-or-neither — *sensitive* |
| `TRUSTED_ORIGINS` | optional extra origins |

### Vercel project **web** (Root Directory `client/`)

| Variable | Example / notes |
|---|---|
| `NEXT_PUBLIC_APP_URL` | `https://www.example.com` |
| `NEXT_PUBLIC_API_BASE_URL` | `https://api.example.com` — **required** for split origin (browser + server fetches) |
| `API_PROXY_TARGET` | **leave unset** (development-only) |

Production startup validation fails closed without `BETTER_AUTH_SECRET`/`BETTER_AUTH_URL`/`FRONTEND_URL` — a missing var surfaces immediately as a failed function boot, not silent misbehaviour ✅.

---

## 5. Better Auth deployment considerations

1. **Topology:** Better Auth lives inside the Express API project; the web project is a pure client. `baseURL` = `https://api.example.com`.
2. **Cookie sharing (C3):** with `crossSubDomainCookies: { enabled: true, domain: 'example.com' }`, the session cookie is issued with `Domain=example.com`, so `www` and `api` are *same-site* and `SameSite=Lax` + `__Secure-` prefix remain intact — **no security downgrade**. Without a custom parent domain this cannot work (two `*.vercel.app` hosts can't share a `Domain` cookie) — hence custom domains are a production prerequisite, not a nicety.
3. **Trusted origins:** ensure `https://www.example.com` ends up in `trustedOrigins` (it does when `FRONTEND_URL`/`CORS_ORIGINS` are set — verify in preview with a cross-origin POST).
4. **Google OAuth:** register the redirect URI `https://api.example.com/api/auth/callback/google` in Google Cloud Console. The client passes `callbackURL = "/dashboard"` — **verify** after login that the redirect resolves to `https://www.example.com/dashboard`; if it resolves against `baseURL`, apply C4 (absolute callback URLs).
5. **`proxy.ts` compatibility:** it checks both plain and `__Secure-` cookie names — unchanged ✅. Server components verify sessions server-side by forwarding the cookie header to the API — works across subdomains ✅.
6. **Sessions are DB-backed** — no store migration, no sticky sessions; instance recycling is safe.
7. **Auth rate limiting** stays in-memory per instance (budget multiplies across instances) — acceptable, documented; the IP-keyed limiter depends on C6 being verified.
8. **Secrets:** `BETTER_AUTH_SECRET` never leaves the server env; never expose it to the web project (it is not a `NEXT_PUBLIC_*` var).

---

## 6. MongoDB production considerations

1. **Use MongoDB Atlas (M0+ free tier is a replica set)** — required by the code's transaction capability probe (`supportsMongoTransactions`) and the documented replica-set requirement (`production-readiness.md` §1).
2. **Network access:** Vercel function egress IPs are dynamic — use Atlas IP access-list entry `0.0.0.0/0` combined with TLS, SCRAM credentials, and (ideally) a dedicated least-privilege DB user. Restricting to static IPs is only possible with Vercel Secure Compute (paid).
3. **Region pairing:** Hobby allows **one** function region — pick it close to the cluster (e.g. Vercel `sin1` (Singapore) + Atlas `ap-south-1`/Southeast Asia) for Bangladeshi users. Static assets are CDN-cached globally regardless; only dynamic API/DB latency follows the function region. The default region is `iad1` (US East) — **do not leave it default** for this audience.
4. **Pool sizing (C2):** `maxPoolSize` 5–10 per instance; Fluid compute scales instances, not connections-per-instance.
5. **Indexes:** production runs `autoIndex: false` — the explicit index script from `production-readiness.md` migration **M-4 must be written, reviewed and executed** before bookings/payments open (unique trackingId/branchCode/payment constraints are load-bearing for correctness).
6. **Migrations:** `migrate-branch-fields.ts`, the `status` backfill and the pricing-rule seed remain approval-gated (unchanged by this audit) — run them from a workstation with `tsx`, never from a function.
7. **Backups/restore (SEC-11):** enable Atlas continuous backups and perform one documented restore test.
8. **Timeouts:** `serverSelectionTimeoutMS: 10_000` bounds cold-start failure modes; `/health/ready` reports DB state for monitoring.

---

## 7. SSLCommerz callback configuration

1. **`API_PUBLIC_URL = https://api.example.com`** — every gateway URL is derived from it:
   - `ipn_url` / `success_url` / `fail_url` / `cancel_url` = `${API_PUBLIC_URL}/api/v1/webhooks/sslcommerz/{ipn,success,fail,cancel}`.
   - These must be reachable from the public internet **and** from the customer's browser. Under the recommended architecture they hit the API function directly — no proxy dependency.
2. **HTTPS is mandatory** for gateway callbacks — Vercel provides TLS on the custom domain ✅.
3. **Store credentials:** sandbox pair for `SSLCOMMERZ_MODE=sandbox` during verification; swap to production credentials at go-live (per-environment env vars). Never reuse sandbox IDs in production.
4. **IPN semantics:** our handlers are POST-only, exempt from `originCheck`, rate-limited (120/min), and answer 2xx for processed/duplicate events, 5xx only for transient gateway failures (so SSLCommerz retries) — all preserved on Vercel ✅.
5. **Browser return:** gateway POSTs to `success/fail/cancel`, our controller replies **303 → `FRONTEND_URL/customer/parcels/...?payment=return`** — cross-domain redirect works as-is ✅.
6. **Dashboard side:** confirm the SSLCommerz merchant panel's configured store/domain matches `https://www.example.com` (merchant URL) while callbacks go to the API domain; run one full sandbox cycle (initiate → pay → IPN → return) in preview before production.
7. **Duration:** server-side validation calls complete in seconds — far inside the 300 s Hobby cap; IPN processing is I/O-bound (fluid compute counts only active CPU).

---

## 8. Potential limitations and risks

### Hobby-plan limits relevant to this application (verified against Vercel docs)

| Limit | Value | Impact on ParcelPro |
|---|---|---|
| Function duration | **300 s** max | CSV exports are streamed (exempt from body caps); 5,000-row exports finish in seconds — fine; very large future exports must stay chunked |
| Memory / CPU | 2 GB / 1 vCPU | Mongoose + aggregation dashboards comfortably fit |
| Function bundle | 250 MB uncompressed | API deps (express/mongoose/mongodb/better-auth) are far below |
| Request body | 4.5 MB (20 MiB beta is Pro-only) | Our own `express.json` cap is 1 MB — no impact |
| Function region | **Single region** (default `iad1`) | **Must** be moved near Atlas/Bangladesh (§6.3) |
| Runtime log retention | **1 hour** | Ship logs to an external drain/Sentry for any real ops (C7) |
| Builds | 45 min/deployment, 100/hour, 100/day, 1 concurrent | Next 16 build is minutes — fine |
| Projects / repo connections | 200 projects; 25 per git repo | Two projects from one repo — fine |
| Domains | 50/project | Fine |
| Cron jobs | available (100/project) | Optional warm-up cron (C7) |
| Proxied-request timeout | 120 s | Only affects external rewrites (Option C) — avoided |
| Fair-use monthly allotments | functions/bandwidth quotas | Check Vercel's fair-use guidelines once real traffic arrives |

### Application-specific risks

| ID | Risk | Mitigation |
|---|---|---|
| R-1 | **Cold starts** pay DB connect + auth init (first request ≈ hundreds of ms extra) | Memoized connect (C2), optional warm-up cron (C7) |
| R-2 | **In-memory rate limiting per instance** — budgets multiply across scaled instances (already documented in `security-plan.md` §11) | Acceptable at current scale; move to a shared store (e.g. Upstash Redis) before heavy horizontal scaling |
| R-3 | **`req.ip` correctness** behind Vercel's proxy chain feeds the auth limiter | Verify in preview (C6) |
| R-4 | **No CI yet** (DEP-06): Vercel Git deploys run whatever is on the branch | Establish branch protection + required local gates (`npm test` etc.) before enabling auto-deploys |
| R-5 | **Express detection uncertainty**: entry-file detection should match `src/server`, but must be **proven in a preview deployment** before any production cutover | Step 9 of §9 is a hard gate |
| R-6 | **Preview cookie sharing** across `*.vercel.app` domains is unreliable | Custom domains for staging/preview, or preview-scoped `SameSite=None` fallback (§2) |
| R-7 | **No Dockerfile/CI/infra-as-code** — deployment knowledge lives in this doc | Acceptable for two Vercel projects; revisit if the platform changes |
| R-8 | Node runtime version: repo uses Node 22 locally with no `engines` pin | Confirm Vercel's selected Node version matches; pin via project settings if needed |
| R-9 | **Blocking product gaps are unchanged** by hosting: pricing-rule seed (503s), password reset, public tracking, cancellation — see `production-readiness.md` §4 | Hosting readiness ≠ product readiness |

**Not a risk:** filesystem persistence, background jobs, WebSockets, file uploads, `express.static`, server-side sessions — none exist in this codebase (§1.7/§1.8).

---

## 9. Step-by-step deployment plan

> Nothing below was executed in this audit. Order matters; steps 7–9 are hard gates before any production traffic.

1. **Prerequisites:** MongoDB Atlas account + cluster (replica set, region per §6.3); a registered domain; Vercel account (Hobby sufficient); SSLCommerz sandbox credentials.
2. **Apply code changes C1–C6** (separate change stage): serverless entry, connect memoization + pool cap, cross-subdomain cookie env, verify OAuth redirect handling, refresh the `next.config.ts` production note, verify `trust proxy`. Re-run the full gates: `api` `npm test`/`type-check`/`lint`, `client` lint/`type-check`/`test`/`build`.
3. **Atlas setup:** DB user (least privilege), IP access `0.0.0.0/0` + TLS, connection string stored as a Vercel sensitive env var. Run approved migrations (pricing seed M-1, index script M-4 — approval-gated).
4. **Create Vercel projects:** import the GitHub repo twice — project `web` (Root Directory `client/`, framework Next.js) and project `api` (Root Directory `api/`, framework Express — expect zero-config detection of `src/server`). Set the function region on both (near Atlas).
5. **Configure env vars** per §4 (production values; sensitive flags on secrets).
6. **DNS:** point `www.example.com` and `api.example.com` at Vercel; confirm TLS certificates issue automatically.
7. **Preview gate (API):** deploy the `api` project preview; verify `GET /health`, `GET /health/ready`, `GET /api/v1/health`, `GET /api/v1/public/branches`, a sign-in POST (cookie flags: `__Secure-`, `Domain=example.com`), and a 429 under the auth limiter with a correct `req.ip` (C6). **If Express detection fails (R-5), stop and fix the entry (C1) before proceeding.**
8. **Preview gate (Web):** deploy `web` with `NEXT_PUBLIC_API_BASE_URL` set; verify: landing page, register/login/logout, session cookie accepted cross-subdomain, role dashboards via server components, one fee quote + booking (after M-1), Google OAuth round-trip (C4), `originCheck` rejecting a forged cross-origin POST, suspension page.
9. **Payment gate (sandbox):** full SSLCommerz sandbox cycle — initiate → gateway page → return redirect → IPN received at `https://api.example.com/api/v1/webhooks/sslcommerz/ipn` → payment `PAID` → duplicate IPN acked (§7).
10. **Production cutover:** promote both projects to production with production env values (`SSLCOMMERZ_MODE=production`, live store credentials); re-run the post-deploy smoke list from `production-readiness.md` §2 step 8.
11. **Operational setup:** log drain/Sentry (R-1/runtime-log retention), optional warm-up cron (C7), alerting on 5xx/IPN failures, Atlas backup + one restore test, branch protection until CI exists (R-4).
12. **Records:** update `docs/production-readiness.md` with the chosen topology (Option A), regions, and domain map.

---

## Verdict

# READY WITH CHANGES

**Why not READY as-is:** the backend entry point is a long-running `app.listen` server whose startup sequence owns the database connection (C1/C2), session cookies are not yet shareable across the required two-project topology (C3), the frontend's split-origin wiring is assumed but not configured (C4), and the production `next.config.ts` comment/behaviour presumes a reverse proxy that does not exist on Vercel (C5). Express entry detection, OAuth redirect resolution and `req.ip` handling must be proven in a preview deployment.

**Why not NOT READY:** nothing in the application depends on a persistent server, local filesystem, background jobs, WebSockets or uploads; all state lives in MongoDB (serverless-safe, DB-backed sessions); Vercel officially supports exactly this stack (Next.js + Express-as-one-function + Fluid compute); and every gap is a small, additive configuration/entry-point change that touches no business logic and weakens no security control. The Hobby plan's limits (300 s, 2 GB, single region, 1 h log retention) do not conflict with any current workload once the function region is set near the database.
