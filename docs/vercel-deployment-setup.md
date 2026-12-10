# Vercel Deployment Setup — Stage 17C (Same-Origin Proxy)

**Date:** 2026-12-10 · **Stage:** deployment preparation (pre-deploy)
**Predecessors:** [vercel-deployment-audit.md](./vercel-deployment-audit.md) (Stage 17A) · Stage 17B (split-origin, superseded by this document)
**Constraint honoured:** nothing was deployed, no Vercel project was created, no GitHub change was made, no production data was touched, no database outside the throwaway test instance was written, and no secret appears in this document or in any `.env.example`.

**Architecture:** two independent Vercel projects from this one repository — `client/` (Next.js web, the browser-facing origin) and `api/` (Express API). The web project **reverse-proxies** `/api/*` to the API project, so the browser only ever sees **one origin**. This works with Vercel-provided `*.vercel.app` domains — no custom domain, no cross-subdomain cookies.

> Stage 17B's split-origin design (`www` + `api` subdomains, `AUTH_COOKIE_DOMAIN`, browser calls to the API origin) is **obsolete** and was removed in this stage. Local development is unchanged (Next.js dev proxy).

---

## 1. Repository structure & two-project readiness

```
parcel-pro-fullstack/          ← Git repository (single repo, branch main)
├── client/                    ← Vercel project #1 root directory (Next.js 16.5)
│   ├── package.json           ← own lockfile; no dependency on api/
│   ├── next.config.ts         ← /api/* rewrite: dev → API_PROXY_TARGET, prod → API_BASE_URL
│   └── .env.example           ← API_BASE_URL + API_PROXY_TARGET placeholders
├── api/                       ← Vercel project #2 root directory (Express 5 + TS)
│   ├── package.json           ← own lockfile; no dependency on client/
│   ├── src/app.ts             ← shared Express app (default export)
│   ├── src/index.ts           ← serverless entry (export default app)
│   ├── src/server.ts          ← local/long-running entry only (npm run dev/start)
│   └── .env.example           ← placeholders (AUTH_COOKIE_DOMAIN removed in 17C)
├── docs/                      ← planning + audit + this guide (not deployed)
└── (no root package.json, no root vercel.json — by design)
```

| Readiness question | Answer |
|---|---|
| Two independent build roots? | ✅ each folder has its own `package.json`, lockfile and `tsconfig.json` |
| Root config required? | ❌ none — no root `package.json`, no root `vercel.json` |
| Next.js route handlers/middleware under `/api`? | ❌ none — the rewrite cannot conflict with app routes |
| File uploads / local filesystem at runtime? | ❌ none (Stage 17A §1.7) |
| Background jobs / cron / queues / WebSockets? | ❌ none. `scripts/seed-admin.ts` stays a local CLI, never run on Vercel |
| Long-running process on Vercel? | ❌ the serverless entry starts no listener; `app.listen` exists only in `src/server.ts`, used locally |

## 2. Reverse-proxy configuration (§2 of the stage brief)

The rewrite lives in **`client/next.config.ts`** — the standard Next.js mechanism; on Vercel rewrites are compiled into the routes manifest at build time:

```ts
async rewrites() {
  const target =
    process.env.NODE_ENV === "production"
      ? process.env.API_BASE_URL?.trim()                    // backend deployment URL
      : process.env.API_PROXY_TARGET?.trim() || "http://localhost:8080";

  if (!target) {
    throw new Error(
      "API_BASE_URL must be set for production builds: it is the backend deployment URL that /api/* is rewritten to. See client/.env.example.",
    );
  }

  return [{ source: "/api/:path*", destination: `${target.replace(/\/+$/, "")}/api/:path*` }];
},
```

**Why one rule is enough — actual API route prefixes (verified by inspection, not assumed):**

| Prefix | Served by | Through proxy? |
|---|---|---|
| `/api/auth/*` | Better Auth (`app.all('/api/auth/*splat', …)`) — sign-up, sign-in, sign-out, get-session, OAuth callbacks | ✅ yes (browser) |
| `/api/v1/*` | REST API incl. `/api/v1/webhooks/sslcommerz` | ✅ yes (browser); webhooks are called **backend-direct** (§5) |
| `/`, `/health`, `/health/ready` | Express liveness/info | ❌ not proxied — direct backend origin only |

Properties, all verified locally (§6):

- **Path/method/query/body/headers preserved** — the rewrite forwards the request verbatim; response headers including `Set-Cookie` pass back untouched.
- **Cookies preserved both directions** — session cookies are issued for the *frontend* origin (the browser's only origin), `HttpOnly; Secure; SameSite=Lax`, `__Secure-` prefix, **no `Domain=` attribute** (host-only).
- **No page routing through the backend** — only `/api/*` matches; `/`, `/login`, `/customer`, … stay Next.js (verified: frontend `/health` is a Next 404, backend `/health` answers 200 on its own origin).
- **No redirect loops** — the backend never redirects to the frontend origin on API paths; `/api/` → 308 → `/api` is Next's trailing-slash normalisation, then the proxy passes through.
- **Backend stays independently deployable** — it is a separate Vercel project with its own origin; direct health checks and gateway callbacks keep working.
- **Fail closed** — a production build without `API_BASE_URL` **fails the build** instead of shipping a proxy with no target.

No `vercel.json` rewrite block is needed (Next.js handles it), and there is exactly **one** rewrite rule — no conflicts.

## 3. Better Auth under the same-origin architecture

| Item | State |
|---|---|
| Canonical Better Auth URL | `BETTER_AUTH_URL` = **the frontend's public origin**. Startup validation now **requires `BETTER_AUTH_URL === FRONTEND_URL` in production** (fail-closed, replaces the old split-origin rule) |
| Browser auth requests | `authClient` passes **no `baseURL`** — the installed Better Auth resolves `window.location.origin`, so auth always goes to the frontend origin and is rewritten to the backend. Works on any `*.vercel.app` preview host with no baked URL |
| Cookie sharing | `advanced.crossSubDomainCookies` **removed** (Stage 17B/C3); cookies are host-only on the frontend origin. `useSecureCookies` (prod), `httpOnly`, `SameSite=Lax`, `path=/` unchanged |
| `AUTH_COOKIE_DOMAIN` | **removed** — env var, schema validation, config wiring and tests deleted (§5) |
| Trusted origins / CSRF | unchanged: `originCheck` middleware + `TRUSTED_ORIGINS` + Better Auth `trustedOrigins`, all keyed on `FRONTEND_URL` (= the one browser origin). Forged `Origin: https://evil.example` → **403 FORBIDDEN** (verified) |
| Proxy headers | `advanced.trustedProxyHeaders: true` (installed version's official option) lets Better Auth derive the public URL from `X-Forwarded-*`. These headers are **overwritten by Vercel's edge on ingress**; combined with `trust proxy = 1` Express only trusts the first hop. Application code never sets them; forged headers sent **directly to the backend** cannot spoof the public origin for rate limiting/cookies (verified: direct requests still work and are keyed as direct) |
| OAuth initiation/callback | `POST /api/auth/sign-in/social` reaches Better Auth through the proxy (verified: `PROVIDER_NOT_FOUND` when Google is disabled — a handler response, not a routing 404). `GoogleLoginButton` builds absolute `callbackURL` from `window.location.origin` (Stage 17A C4), so the callback lands on the frontend origin and is rewritten to `/api/auth/callback/google` on the backend |
| Session refresh / logout | `get-session`, `sign-out` verified through the proxy; logout returns `Set-Cookie … Max-Age=0` for all three cookies (verified) |
| Rate limiting | auth limiter headers (`ratelimit: "120-in-1min"`) observed through the proxy (verified) |

**Forwarded-header trust model:** the browser → web project → API project path adds one proxy hop. Vercel sets `X-Forwarded-For/Proto/Host` at the edge of **each** project; `trust proxy = 1` trusts exactly one hop. A client sending its own `X-Forwarded-*` to the web project has them overwritten by Vercel. **Real-chain verification (`req.ip` under Vercel, C6) remains a preview gate — not claimed as production-verified.**

## 4. Frontend API configuration (§4 of the stage brief)

| Item | State |
|---|---|
| Browser requests | Always **relative to the frontend origin** (`getApiBaseUrl()` returns `""` in `api-client.ts` and `csv-export-button.tsx`) — `/api/...` hits the rewrite. No deployment URL is ever in the client bundle |
| `authClient` | No `baseURL` — current-origin resolution (§3) |
| Server-side (SSR / server components) | `api-server.ts` and `auth-server.ts` call the **backend directly** (`API_BASE_URL`, one hop fewer than the public proxy), forwarding the caller's `cookie` header. Verified: `/customer` with a session → 200 + rendered user name + backend log shows `GET /api/v1/auth/session`; without a cookie → **307 → /login** |
| Local development | Unchanged: `API_PROXY_TARGET` (default `http://localhost:8080`) for both the dev proxy and SSR fetches; dev chain requires no new variables |
| Split-origin browser config | **Removed:** `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_APP_URL` deleted from code, `.env.example` and docs (verified: zero references remain) |
| Hardcoded URLs | None — `API_BASE_URL` is read from the environment at build (rewrites) and runtime (SSR) |
| Fail-closed | Production `next build` without `API_BASE_URL` → build error; SSR without it at runtime → session check fails closed to `unauthenticated` (never to `localhost`) |

## 5. Backend configuration (§5 of the stage brief)

| Item | State |
|---|---|
| Vercel Functions compatibility | unchanged from 17B: `api/src/index.ts` (`export default app`), `instanceReady` gate behind `VERCEL`, memoized `connectDB` + `maxPoolSize: 10` |
| Proxied requests | Express receives `X-Forwarded-For/Proto/Host` written by the web project's proxy + Vercel edges; `trust proxy = 1` + `trustedProxyHeaders` (§3). Body parsing, CORS (same origin now, still allow-listed), `originCheck` all unchanged |
| CORS | `FRONTEND_URL` = the single browser origin; responses are consumed same-origin, so CORS is effectively belt-and-braces — no wildcard, credentials still allowed |
| Direct backend health | `GET /health`, `GET /health/ready`, `GET /api/v1/health` remain on the API origin for uptime checks (verified: 200 direct; `/api/health` through the proxy is a deliberate 404 — that path does not exist on the backend) |
| MongoDB reuse | unchanged (promise memoization, reset on failure, pool cap) |
| SSLCommerz | `API_PUBLIC_URL` = **backend origin** → `success/fail/cancel/ipn` URLs point at `${API_PUBLIC_URL}/api/v1/webhooks/sslcommerz/*` (**backend-direct**, never through the frontend proxy — the gateway cannot use browser sessions). User-facing returns go to `FRONTEND_URL` pages (`payment.controller`). No code change needed; keep `API_PUBLIC_URL` = the API project's own deployment URL |

## 6. Environment variables (placeholders only — no secrets)

`.env.example` files are the canonical templates; `.env` files are git-ignored. Generate the secret locally with `openssl rand -base64 48` and paste it **only** into the Vercel dashboard.

### Project `parcel-pro-web` (Root Directory `client`)

| Variable | Example / notes | Required |
|---|---|---|
| `API_BASE_URL` | `https://<api-project>.vercel.app` — backend deployment URL: build-time `/api/*` rewrite target **and** runtime SSR fetch origin | ✅ production (build **and** runtime; build fails without it) |
| `API_PROXY_TARGET` | *leave unset* | development only (Next dev proxy); ignored in production |

**Removed (17C):** `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_API_BASE_URL` — no longer referenced anywhere.

### Project `parcel-pro-api` (Root Directory `api`)

| Variable | Example / notes | Required |
|---|---|---|
| `NODE_ENV` | `production` | ✅ pin explicitly (guarantees the fail-closed validation runs) |
| `DATABASE_URL` | MongoDB Atlas connection string (SRV) | ✅ |
| `DATABASE_NAME` | `parcel-pro` | ✅ |
| `BETTER_AUTH_SECRET` | ≥ 32 chars, `openssl rand -base64 48` | ✅ production |
| `BETTER_AUTH_URL` | **frontend origin** — `https://<web-project>.vercel.app` | ✅ production; must equal `FRONTEND_URL` |
| `FRONTEND_URL` | `https://<web-project>.vercel.app` — CORS + `originCheck` allow-list | ✅ production |
| `LOG_LEVEL` | `info` (default) | optional |
| `TRUSTED_ORIGINS` | extra comma-separated origins | optional |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | empty = Google sign-in disabled | optional |
| `SSLCOMMERZ_MODE` / `SSLCOMMERZ_STORE_ID` / `SSLCOMMERZ_STORE_PASSWORD` | payments (sandbox default) | required together for payments |
| `API_PUBLIC_URL` | **backend origin** — `https://<api-project>.vercel.app` (gateway callbacks/IPN, §5) | required with the credentials above |
| `PORT` | not used on Vercel (function platform) | local only |
| `INITIAL_ADMIN_*` | local `npm run seed:admin` only — **never set on Vercel** | local only |

**Removed (17C):** `AUTH_COOKIE_DOMAIN` — deleted from the schema; production now *rejects* split origins (`BETTER_AUTH_URL` ≠ `FRONTEND_URL` fails startup).

**Fail-closed behaviour (verified):** production boot without `BETTER_AUTH_SECRET`/`BETTER_AUTH_URL`/`FRONTEND_URL` → exit 1 with `Invalid environment configuration: …`; `BETTER_AUTH_URL` ≠ `FRONTEND_URL` in production → exit 1 with `… must be the same origin in production (same-origin proxy deployment)`; production web build without `API_BASE_URL` → build error.

**Secrets hygiene:** every variable above is either non-secret or backend-only; no `NEXT_PUBLIC_*` variable carries a secret, and `API_BASE_URL` (the only new browser-adjacent variable) is a plain URL that is also visible in network traffic by design.

## 7. Test results

All gates run in this repository on 2026-12-10:

| Gate | Result |
|---|---|
| `api`: `npm test` | ✅ **224/224** (29 suites; 17C: removed 4 obsolete split-origin tests, added same-origin/cookie-domain tests) |
| `api`: `npm run type-check` / `npm run lint` / `npm run build` | ✅ green; `dist/index.js` emitted |
| `client`: `npx next typegen` / `npm run lint` / `npm run type-check` | ✅ green |
| `client`: `npm test` | ✅ **102/102** (30 suites) |
| `client`: `npm run build` (plain) | ✅ production build green |
| `client`: `npm run build` (with `API_BASE_URL`) | ✅ production build green with the rewrite target injected as Vercel would |
| `npm audit` (both projects) | ✅ **0 vulnerabilities** |

**Locally verified behaviour** (production build of both projects; API served exactly as `@vercel/node` invokes it — `dist/index.js` as the handler, `NODE_ENV=production`, `VERCEL=1`; frontend `next start` with `API_BASE_URL` set; **throwaway** podman `mongo:7` on port 27171 with a scratch database, separate from any existing or future production database):

| # | Check | Result |
|---|---|---|
| 1 | Browser API calls through the frontend proxy (`/api/v1/health`) | ✅ 200, `database: "connected"` |
| 2 | Registration through the proxy | ✅ 200, user created, `__Secure-…session_token` cookie set |
| 3 | Login through the proxy | ✅ 200, token + user returned |
| 4 | Session persistence after "refresh" (`get-session` with saved cookie) | ✅ full session + user payload |
| 5 | Protected `/api/v1/me` with cookie / without | ✅ 200 / 401 `UNAUTHENTICATED` |
| 6 | Logout | ✅ 200, three `Set-Cookie … Max-Age=0; HttpOnly; Secure; SameSite=Lax` clears; subsequent `get-session` → `null` |
| 7 | Customer routes (`/api/v1/parcels`, `/parcels/dashboard`) as CUSTOMER | ✅ 200 with meta pagination |
| 8 | Operator routes (`/operator/parcels`, `/operator/dashboard`) as OPERATOR with active branch | ✅ 200; without branch → 403 `BRANCH_UNAVAILABLE` (expected RBAC) |
| 9 | Admin route (`/api/v1/admin/users`) as ADMIN | ✅ 200; as CUSTOMER → 403 (RBAC holds through proxy) |
| 10 | Public tracking (`/api/v1/public/track/:id`) | ✅ correct envelope: 404 `Parcel not found` for unknown ID (route + validation working; no data in scratch DB) |
| 11 | Public branches with query string (`?limit=2`) | ✅ 200, query preserved |
| 12 | Customer parcel APIs with query (`?page=1&limit=5`) | ✅ 200, query preserved |
| 13 | Error passthrough (unknown `/api/v1/nope`, wrong method `DELETE /api/v1/public/branches`) | ✅ standard 404 envelope + `requestId` |
| 14 | Body/method passthrough (bad-password sign-in, `HEAD`) | ✅ 401 handler response / 200 |
| 15 | CSRF: forged `Origin: https://evil.example` on sign-in | ✅ 403 `Request origin is not permitted` |
| 16 | Backend direct health (`http://localhost:8081/health`) | ✅ 200 — backend independently reachable |
| 17 | Page paths not proxied | ✅ `/`, `/login`, `/register`, `/track` all 200 from Next.js; frontend `/health` → Next 404 (backend `/health` is direct-only) |
| 18 | SSR session gate: `/customer`, `/operator`, `/admin` with matching role cookie | ✅ 200 each, rendered user name, backend log shows `GET /api/v1/auth/session`; no cookie → 307 `/login` |
| 19 | Cookie attributes | ✅ `__Secure-` prefix, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, **no `Domain=`** (host-only on the frontend origin) |
| 20 | Rate-limit headers through proxy | ✅ `ratelimit: "120-in-1min"` present |
| 21 | OAuth initiation path through proxy | ✅ reaches Better Auth handler (`PROVIDER_NOT_FOUND` for disabled Google — not a routing 404) |

**Requires an actual Vercel deployment — not claimed as verified:**

1. **Google OAuth round-trip** — needs Google credentials and the redirect URI `https://<web-project>.vercel.app/api/auth/callback/google` registered; locally only the routing/handler path was proven.
2. **SSLCommerz IPN/return round-trip** — needs store credentials and gateway reachability of `API_PUBLIC_URL`.
3. **`req.ip` behind Vercel's real `X-Forwarded-For` chain (C6)** — hop-count and rate-limit keying can only be proven against Vercel's edge.
4. **Real browser cookie behaviour** (`__Secure-` acceptance on `https`, SameSite during top-level OAuth redirects, `Set-Cookie` pass-through by Vercel's proxy) — curl proved attribute forwarding, not a browser.
5. **Vercel build/entry detection** of `src/index.ts`, Fluid concurrency, cold-start timings, log retention.
6. Any Atlas-backed production data flow — the tests above used only a scratch database.

## 8. Deployment order & manual steps (all performed by you — none were performed here)

1. **Vercel account** → *Add New → Project → Import this Git repository* → create **two** projects with the settings in §9 (do not accept the single-project import).
2. **No custom domain needed** — both projects work on their `*.vercel.app` domains. (A custom domain is optional and changes nothing architecturally.)
3. **Environment variables:** enter the §6 tables into both projects (Production **and** Preview). Generate `BETTER_AUTH_SECRET` yourself; never commit it. Note `BETTER_AUTH_URL`/`FRONTEND_URL` = the **web** project's URL, `API_PUBLIC_URL` = the **API** project's URL, `API_BASE_URL` (web project) = the **API** project's URL.
4. **MongoDB Atlas:** create a DB user, set network access (Vercel IPs or the Atlas↔Vercel integration), region close to `iad1`, paste the SRV string as `DATABASE_URL`.
5. **Deploy the API project first** (it has no dependency on the web project): check `GET /health`, `GET /health/ready`, `GET /api/v1/health` on its own origin. If Express entry detection fails, stop and fix before continuing.
6. **Deploy the web project** with `API_BASE_URL` set to the API project's deployment URL, then run the preview test procedure in §10.
7. **Google Cloud Console** (when enabling Google sign-in): redirect URI = `https://<web-project>.vercel.app/api/auth/callback/google` (frontend origin — the proxy forwards it).
8. **SSLCommerz:** `API_PUBLIC_URL` = API project URL; IPN = `https://<api-project>.vercel.app/api/v1/webhooks/sslcommerz/ipn`; stay in sandbox first.
9. **Seed the initial admin locally** (`cd api && npm run seed:admin`) — never on Vercel.
10. **Optional later:** warm-up cron (Stage 17A C7), log drain/Sentry (Hobby retains logs 1 h), branch protection/CI (R-4).

## 9. Exact Vercel project settings

### Project A — web (`parcel-pro-web`) — browser-facing origin

| Setting | Value |
|---|---|
| Framework Preset | **Next.js** (auto-detected from `client/package.json`) |
| Root Directory | **`client`** |
| Build Command | `npm run build` (default) |
| Install Command | `npm install` (default; lockfile present) |
| Output Directory | `.next` (default) |
| Node.js Version | default (Node ≥ 20; Next 16 requires it) |
| Region | `iad1` (align with Atlas and the API project) |
| Environment | Production + Preview: `API_BASE_URL=https://<api-project>.vercel.app`. **Do not** set `API_PROXY_TARGET`, `NEXT_PUBLIC_API_BASE_URL` or `NEXT_PUBLIC_APP_URL` |
| Domains | `<web-project>.vercel.app` (works as-is; custom domain optional) |
| Git | deploy on push to `main` (both projects share the repo) |
| Rewrites | **none configured in the dashboard** — the `/api/:path*` rewrite comes from `next.config.ts` at build time |

### Project B — API (`parcel-pro-api`)

| Setting | Value |
|---|---|
| Framework Preset | **Other / Express** — auto-detected (zero-config); entry resolves to `src/index.ts` (`export default app`) |
| Root Directory | **`api`** |
| Build Command | **leave empty/default** — the official Express guide configures no build command; Vercel transpiles the TS entry itself (verified locally with esbuild). A pre-filled `npm run build` is harmless (`tsc` green, `dist/` unused by the function) |
| Install Command | `npm install` (default; lockfile present) |
| Output Directory | none (serverless function, not a static site) |
| Node.js Version | default (Node ≥ 20) |
| Region | `iad1` — **same as the web project and Atlas** |
| Environment | Production + Preview: §6 API table (`NODE_ENV=production` pinned; `BETTER_AUTH_URL`/`FRONTEND_URL` = web project URL; `API_PUBLIC_URL` = this project's URL) |
| Domains | `<api-project>.vercel.app` (production + preview) |
| Crons | none (C7 optional, future: `GET /health` every 10 min) |

**What was deliberately not done:** no deployment, no Vercel project creation, no GitHub push, no DNS change, no production database touched, no root configuration, no duplicated dependencies, no new runtime dependency.

## 10. Preview testing procedure (after you deploy)

Run against the **web project's preview URL** (the proxy is the only entry the browser needs) and the **API project's preview URL** (direct checks):

1. `GET <api>/health`, `GET <api>/health/ready`, `GET <api>/api/v1/health` → 200.
2. `GET <web>/` , `/login`, `/register`, `/track` → 200 (Next.js, not proxied).
3. Register → login → reload (session persists) → logout → reload (anonymous). In DevTools confirm cookies are host-only on the web origin: `__Secure-parcelpro.session_token`, `HttpOnly`, `Secure`, `SameSite=Lax`, **no `Domain`**.
4. `GET <web>/api/v1/health` → 200 (proxy works); `GET <web>/health` → 404 (pages not proxied).
5. Role dashboards: customer `/customer`, operator `/operator`, admin `/admin` each render for the matching role and redirect (307) otherwise.
6. Public tracking with a real Tracking ID → 200 with data.
7. Forge a cross-origin `fetch`/form post to `<web>/api/auth/sign-in/email` → expect 403 from `originCheck`.
8. Google OAuth (if enabled): sign-in → consent → redirected back to the **web** origin, session cookie set, landing on the intended page (Stage 17A C4).
9. **C6 check:** trigger the auth rate limiter and confirm the reported keying behaves (correct client IP semantics behind Vercel's proxy).
10. Check API logs for `X-Forwarded-For` sanity and confirm no `SERVICE_UNAVAILABLE` cold-start retries after warm-up.

## Known limitations

1. **Vercel-only behaviours are unverified until deployed** — entry detection, `req.ip` hop count (C6), browser cookie acceptance, Fluid concurrency, cold-start timing (§7 list).
2. **Google OAuth and SSLCommerz round-trips need real credentials** — routing was proven locally; end-to-end is a deployment step.
3. **Hobby plan:** 300 s max duration, 4.5 MB request body, 250 MB function bundle, 1 h log retention — fine for this app today; add a log drain if you need history.
4. **Double proxy hop for browser API calls** (browser → web → API): negligible latency on Vercel's network, but response headers like `ratelimit` pass through Vercel's rewrite layer — verify their presence in preview.
5. **SSR fetches bypass the public proxy** (`API_BASE_URL` direct) — they must keep the same `API_BASE_URL` value as the rewrite or sessions would be checked against a different deployment.
6. **Two projects share one repo** — a push deploys both; a broken API deploy can break the web app's API calls until redeployed (order: API first, §8.5).
7. **Preview deployments use whatever `API_BASE_URL` you set for Preview** — point Preview env at the API project's preview deployment (or its production URL if you accept cross-environment calls during testing).
