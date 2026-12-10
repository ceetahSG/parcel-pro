# ParcelPro — Architecture & Planning Documentation

**Client:** Bangla Express Courier Ltd. (fictional, training project)
**Project:** ParcelPro — Online Courier Management Platform
**Status:** Draft for client review and approval
**Prepared:** 5 December 2026
**Brief version analysed:** 1.0, December 2026

This `/docs` set is the pre-development plan requested in section 14 of the client brief. It does not itself add application code. The repository now also contains an initial scaffold; see [Current implementation status](#current-implementation-status).

## Reading order

| # | Document | Purpose |
|---|---|---|
| 1 | [requirements-analysis.md](./requirements-analysis.md) | What the client asked for, priorities, gaps, conflicts, acceptance criteria |
| 2 | [database-design.md](./database-design.md) | Reviewed and proposed data model, relationships, indexes, validation |
| 3 | [system-architecture.md](./system-architecture.md) | Application structure, auth, RBAC, API layer, deployment, configuration |
| 4 | [business-workflows.md](./business-workflows.md) | Parcel lifecycle, payment, COD, cancellation, tracking and admin workflows |
| 5 | [api-design.md](./api-design.md) | REST contract, endpoint catalogue, response conventions, authorization |
| 6 | [security-plan.md](./security-plan.md) | Threat model and concrete controls for data, roles, branches and payments |
| 7 | [development-roadmap.md](./development-roadmap.md) | Phased delivery plan, dependencies, testing and exit criteria |
| 8 | [open-questions.md](./open-questions.md) | Every unresolved or ambiguous point, with proposed defaults and blocking phase |

The original brief is preserved at [`reference/ParcelPro-Client-Project-Brief.pdf`](./reference/ParcelPro-Client-Project-Brief.pdf) with an extracted text copy beside it.

## Key proposals at a glance

- **Backend-first delivery.** Express + TypeScript + MongoDB is built and tested as a complete API before the Next.js application is wired to it.
- **One origin in production.** The Next.js app and Express API are served behind one domain (`/` → Next.js, `/api` → Express). This avoids cross-site cookie problems and makes Better Auth sessions reliable. **Update (Stage 17C):** on Vercel this is implemented as two projects where the web project reverse-proxies `/api/*` to the API project, so the browser sees a single origin (works with free `*.vercel.app` domains, no custom domain needed) — see [vercel-deployment-audit.md](./vercel-deployment-audit.md) and [vercel-deployment-setup.md](./vercel-deployment-setup.md). Local development remains single-origin through the Next.js dev proxy.
- **Better Auth runs inside the Express API.** The API remains the single authority for authentication, role checks and branch scoping. The Next.js app is a client of that API.
- **Five proposed domain collections are retained and extended**, plus framework-required auth collections and two supporting collections (`payment_events`, `pricing_rules`). An optional `audit_logs` collection is recommended.
- **Money is stored as integer poisha**, weight as integer grams, and timestamps in UTC. Reporting uses Asia/Dhaka day boundaries.
- **The parcel is a state machine.** Every transition is an explicit action with server-side preconditions, a branch check and an append-only tracking-history entry.
- **Payments are attempt-based.** A parcel may have several failed/abandoned payment attempts but the database permits only one successful prepaid payment per parcel. Payment is confirmed only after server-side gateway validation. Gateway transaction identifiers are stored as strings, never ObjectIds.
- **The original schema is the baseline.** Every original collection and attribute is reconciled in `database-design.md`, with no silent removals.
- **Public tracking uses a separate, allow-listed projection.** It never returns the parcel document directly.
- **Suspension is enforced on every authenticated request**, not only at login.
- **shadcn/ui is the frontend component library** (decision D1 in [open-questions.md](./open-questions.md#7-decisions-log)). Shared UI primitives live in `client/src/components/ui/`, styled with Tailwind tokens; the public site and every portal are built from the same components (see [requirements-analysis.md §7.1](./requirements-analysis.md#71-frontend-ui-stack-decision-recorded-2026-12-07)).

## Original schema reconciliation

The **initial database collection attribute list** was supplied by the client on **2026-12-06** and is now the baseline for the database review. [database-design.md](./database-design.md#23-field-by-field-comparison-with-the-original-schema) contains a field-by-field comparison in which every original attribute is classified as Retained, Modified, Replaced or Removed, with a reason. No original attribute was silently removed. Q0 in [open-questions.md](./open-questions.md) is closed; the remaining schema decisions are Q-41 (category), Q-42 (`employeeId`), Q-43 (gateway ID mapping) and Q-44 (declared value).

## Current implementation status

Audited on **2026-12-10** (Stage 16 full-system QA). The approved architecture is unchanged; this is what actually exists today. Per-requirement detail lives in [requirements-implementation-status.md](./requirements-implementation-status.md).

| Path | State |
|---|---|
| `api/` | Complete Express + TypeScript + Mongoose backend: Better Auth (email/password + gated Google sign-in), RBAC with per-request status/branch checks, customer booking with idempotency, the parcel state machine with append-only tracking history, pricing engine + fee quotes, SSLCommerz prepaid payments with server-side validation and deduped IPN, COD collection, operator branch portal, admin management (branches/operators/users/payments) and Stage 15 reporting/CSV exports. Verified by **208 tests in 27 suites** (`npm test`), plus `npm run lint` and `npm run type-check` — all green. |
| `client/` | Next.js App Router app: public landing page, fee calculator, auth screens, role-based dashboards (customer/operator/admin), booking flow, parcel browsing/detail, admin management browsers, report pages, profile and suspension screens — built from **shadcn/ui** primitives. Verified by **89 tests**, ESLint, `tsc` and a production `next build` — all green. |
| `docs/` | This planning set plus the Stage 16 audit documents: [qa-report.md](./qa-report.md), [security-audit.md](./security-audit.md), [production-readiness.md](./production-readiness.md), [requirements-implementation-status.md](./requirements-implementation-status.md), and the deployment set: [vercel-deployment-audit.md](./vercel-deployment-audit.md) (Stage 17A compatibility audit), [vercel-deployment-setup.md](./vercel-deployment-setup.md) (Stage 17C same-origin proxy setup, environment tables, preview test procedure and exact project settings), [database-migration-plan.md](./database-migration-plan.md) (read-only inventory and safe procedure for migrating the development data to a production Atlas cluster — plan only, not executed). |

**Not implemented / blocked (summary):**

- Public tracking endpoint and result page (`/track` still says "launching soon") — TRK-01.
- Customer cancellation and admin cancel/refund routes — LIFE-12/LIFE-13, blocked on Q-11.
- Password reset / email delivery — AUTH-04/07, blocked on the email provider (Q-20).
- Live fee quotes and bookings return `503` until the pricing rule is seeded (Q-01/Q-02/Q-04 approval).
- The `status` backfill migration (`migrate-branch-fields.ts` and the branch `status` backfill) has never been executed — approval required; until then the public branch list deliberately serves all branches (see [open-questions.md §12.2](./open-questions.md)).
- No CI pipeline, hosting, backups or monitoring yet — see [production-readiness.md](./production-readiness.md).

**Notes:**

- The API exposes `GET /health`, `GET /health/ready`, `GET /api/v1/health` and the public branch endpoints `GET /api/v1/public/branches` / `GET /api/v1/public/branches/:branchCode`. The public list is unfiltered and unpaginated by documented decision (above).
- Branch creation *is* routed now (admin-only) — the earlier "intentionally not routed" note applied to the pre-RBAC scaffold era.
- `api/.env` holds local credentials and is git-ignored; use `api/.env.example` as the template. Never commit secrets.
- The frontend folder is `client/` (not `web/`); the project is a single git repository at the root (`main`) — do not re-initialise a separate client repo.

## Approval gate

Per the brief, implementation should not begin until this plan is reviewed and approved. The unresolved items that block specific phases are listed in [open-questions.md](./open-questions.md).
