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
- **One origin in production.** The Next.js app and Express API are served behind one domain (`/` → Next.js, `/api` → Express). This avoids cross-site cookie problems and makes Better Auth sessions reliable.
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

Audited on **2026-12-06**. The approved architecture is unchanged; this is what actually exists today.

| Path | State |
|---|---|
| `api/` | Express + TypeScript + Mongoose backend foundation. Env validation, request IDs, request logging, CORS/helmet, body limits, health checks (`/health`, `/health/ready`, `/api/v1/health`), the response/error envelope, Zod validation middleware, ESLint, a `node:test` suite and a corrected read-only public branch module exist. Better Auth, users, parcels, payments, tracking, pricing and admin routes are **not** implemented yet. |
| `client/` | Next.js App Router app with a development proxy for `/api/*`, auth screens (login, register, profile, suspension), role shells and the public landing page (navbar, hero Tracking ID search, static sections, branches list, footer), all built from **shadcn/ui** primitives in `client/src/components/ui/`. Fee calculator, public tracking result, booking and the portal dashboards are **not** implemented yet. |
| `docs/` | This planning set. |

- The API exposes `GET /health` (liveness), `GET /health/ready` (readiness), `GET /api/v1/health` (API/database/environment status) and the public branch endpoints `GET /api/v1/public/branches` and `GET /api/v1/public/branches/:branchCode`.
- The public branch list is not yet paginated or filterable, and cannot filter by active status because the `status` field is a Phase 1 addition. The endpoint catalogue in [api-design.md](./api-design.md) describes the target contract.
- Branch creation is intentionally not routed until admin authentication and RBAC exist (Phase 1). The existing create service/controller are kept for that phase.
- The API has ESLint (`npm run lint`) and a `node:test` suite (`npm test`, run through `tsx`) covering environment validation, the error envelope, validation middleware and the health endpoints. The web app has its own ESLint. The API was moved from TypeScript 7 to TypeScript 6 so `typescript-eslint` supports it.
- `api/.env` holds local credentials and is git-ignored; use `api/.env.example` as the template. Never commit secrets.
- The frontend folder is `client/` (not `web/`).
- The project is now a single git repository at the root (`main`). The previous `client/.git` history was consolidated externally during the audit; keep one repository at the root and do not re-initialise a separate client repo.

## Approval gate

Per the brief, implementation should not begin until this plan is reviewed and approved. The unresolved items that block specific phases are listed in [open-questions.md](./open-questions.md).
