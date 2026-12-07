# ParcelPro — Development Roadmap

**Approach:** Backend-first, modular monolith, vertical demos per phase
**Status:** Proposed for review
**Related:** [Requirements](./requirements-analysis.md) · [System architecture](./system-architecture.md) · [Open questions](./open-questions.md)

---

## 1. Planning assumptions

| Assumption | Value |
|---|---|
| Team | 2 full-stack developers, part-time designer, client operations contact for UAT |
| Duration | ~16 weeks from approval (indicative; dates to be agreed) |
| Client response time | Within 2 working days, as stated in the brief |
| Backend first | API foundation, data model, auth, state machine and payments before frontend integration |
| Frontend | Next.js App Router + TypeScript + Tailwind + shadcn/ui |
| Deployment | One origin, reverse proxy, MongoDB Atlas replica set |
| Environments | Local, staging, production |
| Payment | SSLCommerz sandbox throughout development; live only after sign-off |

If the team is one developer, expect ~20–24 weeks. If a third developer joins after the API contract is stable, frontend integration can overlap with later backend phases without changing the sequence of backend foundations.

Dates will be set after Phase 0, when the client answers the blocking questions and provides accounts/credentials.

---

## 2. Phase overview

| Phase | Focus | Indicative weeks | Key output |
|---|---|---|---|
| 0 | Discovery, approval, environments | 1 | Signed-off plan, wireframes, credentials |
| 1 | Backend foundation, auth, RBAC, branches | 2–3 | Secure API skeleton + admin branch management |
| 2 | Pricing and public APIs | 4 | Fee calculator, public branches/coverage |
| 3 | Booking, tracking, cancellation | 5–6 | Customer parcel backend |
| 4 | Operator workflows and COD | 7–8 | Full parcel journey backend |
| 5 | Online payments | 9–10 | SSLCommerz prepaid flow with safety controls |
| 6 | Admin management and dashboards | 11 | Complete admin backend |
| 7 | Frontend integration | 12–14 | Working responsive web app |
| 8 | Hardening, deployment, handover | 15–16 | Live system, evidence, docs, walkthrough |

---

## 3. Phase details

### Phase 0 — Discovery, approval and environment setup

**Objective:** Turn this plan into an approved, unambiguous build baseline and prepare every external dependency.

**Tasks**

- Review these documents with the client; resolve or explicitly accept defaults for blocking questions. The minimum decision set for Phase 1 is listed in [open-questions §10.2/§10.3](./open-questions.md#10-pre-phase-1-review-2026-12-06): Q-14, Q-16, Q-17 (access-control half), Q-31, Q-42, plus an explicit accept-or-defer for Q-21, Q-27 and Q-29.
- Produce wireframes/screen map for visitor, customer, operator and admin.
- Finalise the API contract v0 and status/enum glossary.
- Set up:
  - MongoDB Atlas dev/staging/production (replica set);
  - SSLCommerz sandbox account and IPN-accessible staging URL;
  - Google OAuth credentials;
  - email provider for password reset/staff invitations;
  - image storage (Cloudinary/S3) decision and credentials;
  - map provider decision (Should feature);
  - domain, TLS and reverse-proxy plan;
  - error monitoring (Sentry or equivalent) if used.
- Confirm the initial branch list, pricing rules, max weight, COD product amount policy, cancellation/refund policy, and reporting time zone.
- Set up repository conventions, branch protection, CI skeleton, issue board and definition of done.
  - Dependency policy: keep `npm audit` at 0 vulnerabilities; do **not** use `npm audit fix --force` (it downgrades nodemon). The dev-only nodemon→minimatch advisory is resolved with an npm `overrides` entry (`minimatch ^11.0.10`), verified by audit and a live nodemon restart test.
- Agree demo data and acceptance test script.

**Deliverables**

- Client-approved requirements/architecture/database/security/roadmap documents.
- Wireframes for all Must screens.
- API contract v0 (OpenAPI or equivalent).
- Working dev/staging environments and credentials.
- Risk register and decision log.
- Final phase plan with dates.

**Dependencies:** Client availability; decision-makers for payment/refund/COD policies; access to accounts.

**Testing / verification**

- Requirement walkthrough: every Must item mapped to a screen and endpoint.
- Security-sensitive flows reviewed with the client (suspension, branch scope, public tracking, COD, refunds).
- Environment smoke test: DB connectivity, sandbox gateway reachability, email send, OAuth redirect.

**Exit criteria**

- Blocking questions resolved or defaults approved in writing.
- Credentials and environments ready.
- Wireframes and API contract approved.
- No open question prevents Phase 1.

---

### Phase 1 — Backend foundation, authentication, RBAC and branches

**Objective:** Build the secure API skeleton and identity/authorization foundation that every later phase depends on.

**Status note (2026-12-06):** Foundation items below are implemented and verified — TypeScript/ESLint/test harness, env validation (fail-closed in production), request ID + structured logging, helmet/CORS allow-list, Zod `validate`, `AppError` + global error handler, response envelope, 404 handler, health endpoints (lint, type-check, 22 tests and build green; `npm audit --omit=dev` clean). **Remaining:** rate limiting, Better Auth, guards, branch CRUD/admin, seeds, OpenAPI, and the branch data migration below.

**Status note (2026-12-07):** Auth foundation merged (`af2651d` + review fixes): Better Auth at `/api/auth/*` (email/password; Google button gated on `GOOGLE_OAUTH_*` env), session cookies (`HttpOnly`/`SameSite=Lax`/`Secure` in production), guards (`requireAuth`/`requireActiveUser`/`requireRole`/branch scope), rate limiting, Origin/Referer rejection on state-changing requests, immediate suspension with session revocation, admin user/operator provisioning endpoints, `seed-admin` script, and the client auth pages (login/register/protected layouts). Verified 2026-12-07 — lint, type-check, **33/33 tests**, build, `npm audit` (0 vulnerabilities), live smoke (health, headers, error envelope, evil-origin 403, graceful shutdown). **Remaining in Phase 1:** branch CRUD/admin endpoints, password-reset email delivery (blocked on Q-20), OpenAPI/Postman collection, demo seeds, the branch field migration (**not executed** — approval required), and review of the two legacy `users` documents (no `role`/`accountStatus`).

**Tasks**

- Project setup: TypeScript strict, formatting/lint, test runner, folder structure, env validation.
- Database connection, transaction support check, index-creation strategy.
- Cross-cutting middleware:
  - request ID, structured logging;
  - CORS/helmet/body limits;
  - Zod validation;
  - `AppError` + global error handler;
  - response envelope;
  - rate limiting;
  - not-found handler.
- Security readiness additions per [security-plan §17.2](./security-plan.md#17-security-readiness-review-2026-12-06): rate limiter (after CORS, before routers, proxy-aware), Origin/Referer check on state-changing requests, session cookie policy (`HttpOnly`/`Secure`/`SameSite=Lax`).
- Better Auth integration:
  - mount at `/api/auth/*` before body parsing as required;
  - user schema + additional fields (`role`, `status`, `branchId`) with server-only input;
  - email/password + Google;
  - password reset (email provider);
  - session cookie configuration;
  - first Admin seed.
- User model and business fields; role/status invariants.
- Guards: `requireAuth`, `requireActiveUser`, `requireRole`, branch scope helper.
- Branch model fixes and admin CRUD:
  - unique branch code only;
  - division/district validation;
  - status;
  - optional coordinates;
  - public active-only listing.
  - **Existing data:** run `api/scripts/migrate-branch-fields.ts` — dry-run first, review the report, then `--apply` (writes a backup to `api/backups/` first) with explicit approval; re-run the dry-run to confirm "nothing to do". Renames legacy `Name`→`name` / `address`→`addressLine` and drops the stale unique indexes on `Name`/`address`/`district`/`area`/`phone`. **Not yet executed.** Details: [database-design §11.2.1](./database-design.md#1121-legacy-branches-field-name-migration-devstaging-data).
- Immediate suspension mechanism: status update + session revocation + per-request check.
- Seed script (admin, demo branches, demo customer/operator optional).
- Test harness: unit + integration with a test database/replica set.
- OpenAPI skeleton and Postman/HTTP collection.

**Deliverables**

- Running Express API with auth, users, branches and guards.
- Seed/setup command for the first Admin and demo branches.
- Security tests for role escalation and suspension.
- Documented env/setup instructions.
- CI running type-check, lint and tests.

**Dependencies:** Phase 0; MongoDB; auth/email credentials.

**Testing**

- Unit: validation, phone/email normalisation, role/status helpers.
- Integration: signup/login/logout, Google (stubbed or sandbox), password reset, duplicate email, branch CRUD, unique branch code.
- Security: customer cannot reach admin branch endpoints; suspended user blocked mid-session; role fields cannot be self-assigned.
- Data: operator requires branch; customer/admin cannot have operator branch invariant violated.

**Exit criteria**

- Admin can log in and manage branches.
- Customer can register/log in and is always `CUSTOMER`.
- Suspended user is blocked immediately.
- Branch validation and uniqueness work.
- All tests green; no critical security issue.

---

### Phase 2 — Pricing engine and public APIs

**Objective:** Deliver the public catalogue and the single authoritative fee calculator.

**Tasks**

- `pricing_rules` model and seed with brief rates.
- Fee engine:
  - billable kg rounding;
  - Dhaka-to-Dhaka base;
  - extra kg;
  - max weight;
  - snapshot builder.
- Public endpoints:
  - active branch list/search;
  - branch detail by code;
  - coverage summary (optional);
  - fee quote by districts or branches.
- Validation and rate limiting for public endpoints.
- Short cache for active pricing rule/public branches, with invalidation on update.
- Admin pricing rule read/create (optional at this phase; seed is sufficient for launch).
- Tests for every fee example in the brief and edge weights.

**Deliverables**

- Public branch and fee APIs.
- Pricing rule seed and engine.
- Documented fee breakdown.
- Unit tests covering the pricing table.

**Dependencies:** Phase 1; confirmed Dhaka definition and max weight.

**Testing**

- 0.5/1/1.5/2.5 kg Dhaka and outside-Dhaka cases.
- Exact 1 kg boundary; just-over-1 kg rounding.
- Unknown/inactive branch; invalid district; over-limit weight.
- Public response contains no private data.
- Performance: fee quote p95 well under target.

**Exit criteria**

- Fee calculator matches the brief for all documented examples.
- Only active branches appear publicly.
- Pricing is server-authoritative and versioned.
- No hardcoded fee in another module.

---

### Phase 3 — Parcel booking, tracking and cancellation

**Objective:** Deliver the customer's core backend: book, track, list, cancel.

**Tasks**

- Parcel model, enums, indexes, sender/receiver snapshots, pricing snapshot.
- Tracking ID generator (high entropy, unique).
- Booking service with transaction:
  - validate branches/weight/fields;
  - calculate fee;
  - create parcel + `BOOKED` history;
  - idempotency.
- History model and append-only guard.
- Public tracking projection and endpoint:
  - allow-list DTO;
  - status labels;
  - timeline;
  - rate limit.
- Customer endpoints:
  - list/search/filter own parcels;
  - detail;
  - timeline;
  - cancel while `BOOKED`;
  - payment status display (prepaid unpaid).
- Cancellation payment handling for unpaid/pending/paid (refund-pending).
- Estimated delivery date placeholder/field (rule TBD).
- Privacy tests.

**Deliverables**

- Complete customer booking/tracking/cancellation backend.
- Public tracking endpoint with privacy projection.
- Idempotent booking and immutable history.
- API documentation/examples.

**Dependencies:** Phases 1–2; COD product amount policy; cancellation/refund policy.

**Testing**

- Booking validation: inactive branch, invalid phone, over-weight, COD amount, prepaid amount.
- Idempotency: duplicate request returns one parcel.
- Concurrency: duplicate tracking ID retry; double booking.
- Ownership: customer cannot read/cancel another's parcel.
- Public privacy: forbidden-field assertions; malformed/unknown Tracking ID.
- History: exactly one `BOOKED` event; no update/delete.
- Cancellation: unpaid, pending, paid; terminal state.

**Exit criteria**

- A customer can book prepaid and COD parcels (unpaid) and see them.
- Public tracking works and leaks no PII.
- Cancellation rules enforced.
- Booking/tracking acceptance scenarios pass at API level.

---

### Phase 4 — Operator workflows and COD

**Objective:** Implement the complete branch-side parcel journey and COD collection.

**Tasks**

- Operator dashboard aggregates.
- Branch-scoped parcel lists (`at_branch`, `incoming`, `booked_here`, `destined_here`).
- Transition service/state machine:
  - receive-origin, dispatch, receive-destination, out-for-delivery, deliver, fail, retry;
  - conditional updates + history in transaction;
  - action-specific branch/status checks.
- Same-branch path.
- COD collection:
  - amount due validation;
  - COD payment creation;
  - delivery transaction;
  - unique constraint.
- Failure reasons and attempt tracking.
- Branch scope helper applied to every query/action.
- Concurrency tests for transitions.
- Admin read-only parcel oversight skeleton (or defer to Phase 6; basic inspection useful for support).

**Deliverables**

- Operator API covering the full journey.
- Branch dashboard and lists.
- COD collection and failure/retry.
- Branch isolation and transition tests.

**Dependencies:** Phase 3; branch deactivation policy; retry policy.

**Testing**

- Full transition matrix, including invalid transitions.
- Operator cannot access/act on another branch's parcel (404).
- Two operators race; one wins.
- COD below due rejected; duplicate collection impossible; overpayment recorded correctly.
- Failed delivery reason mandatory; no payment; retry works.
- Dashboard counts reconcile with queries.
- History events match actions, with actor/branch/time.

**Exit criteria**

- Parcel can complete cross-branch and same-branch journeys.
- COD delivery and failed-delivery/retry work end-to-end at API level.
- Branch isolation proven by tests.
- Acceptance criteria 2 and 3 (backend) pass.

---

### Phase 5 — Online payments (SSLCommerz)

**Objective:** Deliver safe prepaid payments, including retry and reconciliation.

**Tasks**

- Payment attempt model, payment events, indexes.
- Initiate payment endpoint:
  - owner/prepaid/unpaid checks;
  - server amount;
  - idempotency;
  - gateway session;
  - store identifiers.
- SSLCommerz integration:
  - sandbox credentials;
  - success/fail/cancel return URLs;
  - IPN endpoint;
  - server-side validation;
  - signature/validation checks.
- IPN processing:
  - event dedupe;
  - amount/currency/tran_id checks;
  - idempotent state transition in transaction;
  - late payment after cancellation → refund-pending;
  - mismatch/alert path.
- Payment status/sync endpoint.
- Retry/abandoned payment flow.
- Basic admin payment list (full monitoring polish in Phase 6).
- Reconciliation and failure alerts.

**Deliverables**

- Prepaid payment end-to-end in sandbox.
- Payment event audit and replay defence.
- Retry of unfinished payments.
- Security tests for payment forgery/replay.

**Dependencies:** Phase 3; SSLCommerz sandbox; staging public URL for IPN; refund policy.

**Testing**

- Successful payment via sandbox.
- Failed/cancelled gateway return does not mark paid.
- Forged success query/body does not mark paid.
- Invalid signature/validation rejected.
- Amount/currency mismatch rejected.
- Replayed IPN idempotent.
- Duplicate initiate attempts safe.
- Double successful payment prevented by unique index.
- Late IPN after cancellation → refund-pending.
- Paid parcel cannot be charged again.
- No card/secrets in logs or responses.

**Exit criteria**

- Client acceptance scenario 1 passes in sandbox.
- Payment safety checklist passes.
- Admin can see payment outcomes.
- No unresolved critical/high payment issue.

---

### Phase 6 — Admin management and dashboards

**Objective:** Complete the management capabilities and business-wide reporting.

**Tasks**

- Admin dashboard aggregations and documented definitions.
- User management:
  - search/filter by role/status;
  - suspend/deactivate/reactivate;
  - immediate session revocation;
  - last-admin/self-suspend protection.
- Operator management:
  - create with active branch;
  - change branch;
  - suspend/reactivate;
  - provisioning flow.
- Branch status management and operational rules.
- Parcel oversight:
  - all parcels, filters, full detail/history/payments;
  - allowed cancellation with reason;
  - refund-pending handling.
- Payment monitoring:
  - all payments, filters, outcomes, branch/collector;
  - manual refund marking (optional).
- Pricing rule management (optional) and audit.
- Recommended audit log for sensitive actions.
- Dashboard performance checks.

**Deliverables**

- Complete admin backend.
- Documented metric definitions.
- Admin management tests.
- Audit trail for sensitive actions (if included).

**Dependencies:** Phases 1–5; confirmed admin cancellation/refund policy.

**Testing**

- Metrics match seeded fixtures and known calculations.
- Date range/time zone correctness.
- Customer/operator cannot access admin APIs.
- Suspension immediate; last admin protected.
- Operator branch change takes effect.
- Admin cancel follows allowed statuses; terminal states immutable.
- Payment monitoring shows all outcomes, no sensitive data.

**Exit criteria**

- All Must backend features are complete.
- Acceptance criteria 6 and 7 (backend) pass.
- Admin can operate the business end-to-end.

---

### Phase 7 — Frontend integration

**Objective:** Connect the approved API to a responsive Next.js application for all roles.

**Tasks**

- Design system: Tailwind tokens, shadcn/ui components (shared primitives in `client/src/components/ui/`, new ones added with `npx shadcn add`), layout, navigation, form patterns.
- Shared API client: envelope handling, cookies, error mapping, request IDs, auth redirects.
- Public site:
  - landing page, coverage/branches, fee calculator, tracking search/result, password reset.
- Auth:
  - signup, login, Google, reset, suspension screen, session handling.
- Customer portal:
  - dashboard/profile/avatar;
  - booking wizard with fee preview and COD amount;
  - parcel list/filters/detail/timeline;
  - pay/retry payment and return page;
  - cancellation;
  - payment history (Should).
- Operator portal:
  - mobile-friendly branch dashboard;
  - parcel views with search/filter;
  - action panel with status-aware buttons;
  - COD collection and failure/retry forms;
  - clear success/error feedback.
- Admin portal:
  - dashboard with totals/breakdowns;
  - branch/operator/user management;
  - parcel oversight/cancel;
  - payment monitoring/refund marking;
  - audit/pricing optional.
- Optional map.
- Accessibility, loading/empty/error states, mobile testing.
- Remove all mock data; wire real endpoints.

**Deliverables**

- Deployed staging web app covering all Must flows.
- Responsive UI for visitor/customer/operator/admin.
- End-to-end acceptance script.
- UI/UX issues log and fixes.

**Dependencies:** Backend endpoints stable; design/wireframes; sandbox gateway.

**Testing**

- Playwright E2E for acceptance scenarios 1–8.
- Mobile viewport tests; touch targets; real phone test.
- Cross-browser smoke.
- API contract tests; no console/network errors.
- Accessibility basics: labels, keyboard, focus, contrast.
- Error-path tests: suspended, invalid state, payment failure, network retry.

**Exit criteria**

- Every Must feature works through the UI.
- Operator flows usable on a phone.
- Public tracking shows no private data.
- Client can complete the acceptance walkthrough on staging.

---

### Phase 8 — Hardening, deployment and handover

**Objective:** Prove security/reliability, go live, and hand over a supportable system.

**Tasks**

- Full regression and acceptance test run.
- Security checklist and targeted penetration review:
  - IDOR, branch scope, role escalation, suspension, public PII, payment forgery/replay, history mutation, CSRF/CORS, upload, injection.
- Performance/load test at 5× indicative volume for key endpoints.
- Backup restore drill; monitoring/alerts; log redaction review.
- Production deployment:
  - domain/TLS, env/secrets, indexes, SSLCommerz live credentials, OAuth production URLs, email domain authentication;
  - disable autoIndex; run index script;
  - smoke tests.
- Demo data for all roles and acceptance scenarios.
- Documentation:
  - setup/runbook;
  - admin guide;
  - operator guide;
  - API/OpenAPI;
  - backup/restore and incident basics.
- Client walkthrough and sign-off.
- Post-launch monitoring window and bug fixing.

**Deliverables**

- Live production system.
- Seed/demo data.
- Source code with setup instructions.
- Admin and operator guides.
- Test evidence (unit/integration/E2E/security).
- Backup/monitoring confirmation.
- Walkthrough session.

**Dependencies:** All prior phases; client acceptance; live gateway/domain.

**Testing**

- Client acceptance criteria 1–8 on production-like staging, then production smoke.
- Security checklist all green (or documented accepted risk).
- Load test results within target.
- Backup restore successful.
- Mobile real-device test.
- Payment live-mode small-value test with client approval (if feasible).

**Exit criteria**

- Client signs off.
- No open critical/high severity issue.
- Monitoring and backups active.
- Handover complete.

---

## 4. Must-feature traceability

| Must feature | Phase |
|---|---|
| Public landing/tracking search | 3 (API), 7 (UI) |
| Fee calculator | 2, 7 |
| Public tracking with privacy | 3, 7 |
| Password recovery | 1, 7 |
| Customer email/Google auth | 1, 7 |
| Profile | 1/3, 7 |
| Booking prepaid/COD | 3, 7 |
| My parcels/search/filter/timeline | 3, 7 |
| Pay online + retry | 5, 7 |
| Customer cancellation | 3, 7 |
| Operator login/dashboard/lists | 1, 4, 7 |
| Parcel handling transitions | 4, 7 |
| COD collection | 4, 7 |
| Failure/retry | 4, 7 |
| Admin dashboard | 6, 7 |
| Branch management | 1, 6, 7 |
| Operator management | 6, 7 |
| User management/suspension | 1, 6, 7 |
| Parcel oversight/cancel | 6, 7 |
| Payment monitoring | 5, 6, 7 |
| Immutable history | 3, 4 |
| Branch isolation | 4 (tests), 7 (UI) |
| Immediate suspension | 1, 6 |
| Public privacy | 3, 7, 8 |
| Payment safety | 5, 8 |

**Should features** (map, payment history, audit log, Bangla) are scheduled after Must items, if time allows. Notifications, bulk booking, riders/GPS, automated refunds and integrations are explicitly out of scope.

---

## 5. Testing strategy

### 5.1 Layers

| Layer | Scope | Tools (suggested) |
|---|---|---|
| Unit | Fee engine, state machine, validators, money/weight, permission helpers, date logic | Vitest/Jest |
| Integration | API + real test MongoDB replica set; auth, RBAC, transitions, payments (mocked/sandbox) | Supertest + test DB |
| Contract | Response envelope, public tracking field allow-list, OpenAPI | Schema assertions |
| E2E | Acceptance scenarios through the UI, mobile viewport | Playwright |
| Security | IDOR/branch/role/suspension/payment/history/privacy | Automated + manual |
| Performance | Public tracking, fee quote, booking, dashboards | k6/autocannon |
| Manual | Operator usability, mobile, client walkthrough | Checklist |

### 5.2 Test data

- Deterministic seed: branches, pricing rule, admin, operators, customers.
- Parcels covering every status, prepaid unpaid/paid, COD pending/collected, failed/retried, cancelled.
- Payment fixtures for every outcome, including late/duplicate.
- Never use real customer data in tests/staging.

### 5.3 CI gates

- Type-check, lint, unit/integration tests, build on every PR.
- Security tests required for auth/parcel/payment changes.
- No merge with failing tests or unresolved critical review comments.
- E2E on staging before release.
- Migration/index script reviewed and run before deploy.

### 5.4 Acceptance test script

Use the client's eight acceptance criteria as the master script, plus:

- customer A cannot access customer B;
- operator A cannot access branch B;
- suspended user blocked mid-session;
- public tracking forbidden-field scan;
- forged/replayed payment attempts;
- duplicate booking/payment attempts;
- COD underpayment/duplicate;
- history mutation attempt;
- last-admin protection;
- mobile operator flow.

---

## 6. Dependencies

| Dependency | Needed by | Owner |
|---|---|---|
| Client answers to blocking questions | Phase 0/1 | Client |
| Branch list and pricing confirmation | Phase 2 | Client |
| COD product amount policy | Phase 3 | Client |
| Cancellation/refund policy | Phase 3/5 | Client |
| SSLCommerz sandbox/live credentials | Phase 0/5 | Client |
| Public staging URL for IPN | Phase 5 | Dev/Client |
| Google OAuth credentials | Phase 1 | Client/Dev |
| Email provider/domain | Phase 1 | Client/Dev |
| Image storage decision | Phase 1/7 | Client/Dev |
| Map provider (Should) | Phase 7 | Client/Dev |
| Domain/TLS/hosting | Phase 0/8 | Client/Dev |
| UAT participation | Phase 7/8 | Client |
| Design/wireframes | Phase 0/7 | Designer |

---

## 7. Risk register

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Ambiguous requirements cause rework | High | Medium | Phase 0 sign-off; document defaults; isolate policy code |
| Payment gateway integration/sandbox issues | Medium | High | Credentials early; sandbox tests; IPN replay tests; reconciliation |
| Auth/cookie/proxy misconfiguration | Medium | High | One-origin deployment; integration test in Phase 1; staging |
| MongoDB without transactions | Medium | High | Require replica set; test transactions; unique indexes |
| Branch scope bug leaks data | Medium | High | Central scope helper; negative tests for every action |
| Public tracking PII leak | Low | High | Allow-list DTO; automated forbidden-field test; review |
| Suspension not immediate | Low | High | Fresh DB check; session revocation; mid-session test |
| Duplicate payment/booking | Medium | High | Unique indexes; idempotency; concurrency tests |
| Frontend integration slips | Medium | Medium | Stable API contract; mock UI allowed; integration phase buffer |
| Deployment/domain delay | Medium | Medium | Start Phase 0; staging early |
| Email deliverability | Medium | Medium | Reputable provider; SPF/DKIM/DMARC; test |
| Client feedback latency | Medium | Medium | 2-day response expectation; weekly demos |
| Scope creep (SMS, pickup, riders) | High | Medium | Out-of-scope list; change request process |
| Data migration from spreadsheets | Medium | Medium | Separate task; not assumed in timeline |
| Legacy branch documents/indexes block new branches | Low | Medium | Idempotent dry-run migration script with backup/rollback; run before branch CRUD ([database-design §11.2.1](./database-design.md#1121-legacy-branches-field-name-migration-devstaging-data)) |
| Security incident | Low | High | Checklist, review, monitoring, backups, least privilege |
| Key-person dependency | Medium | Medium | Documentation, code review, handover |

---

## 8. Definition of done

A feature is done when:

- Acceptance criteria are met and demonstrated.
- Server-side authorization and validation are implemented and tested.
- Error/empty/loading states are handled.
- Unit/integration tests pass; E2E where applicable.
- No secrets/PII in logs or responses.
- API documentation is updated.
- Code reviewed and merged.
- Works on a mobile viewport and current desktop browsers.
- Deployed to staging and smoke-tested.
- Client-facing behaviour is explained in the demo/handover notes.

A release is done when:

- All Must features are complete.
- Security checklist has no open critical/high item.
- Backup restore has been tested.
- Monitoring/alerts are active.
- Client acceptance walkthrough is signed off.
- Production smoke test passes.

---

## 9. Approval gates

| Gate | When | Decision |
|---|---|---|
| A | End of Phase 0 | Approve plan, defaults, wireframes, environments; authorise backend build |
| B | End of Phase 3 | Review booking/tracking backend demo; confirm scope and policies |
| C | End of Phase 6 | Review complete backend/admin; approve frontend integration |
| D | End of Phase 8 | Production go-live and handover sign-off |

No implementation beyond documentation should begin before Gate A, matching the brief's requirement that development starts only after plan approval.

---

## 10. Post-launch backlog (not Phase 1 commitments)

- Branch map and richer coverage page (Should).
- Customer payment history polish (Should).
- Admin audit log UI (Should).
- Bangla localisation.
- Email/SMS parcel notifications (new scope).
- Pickup service (if confirmed as required).
- Multi-hop/hub transfers.
- Return-to-sender workflow.
- Automated refunds/invoicing (new scope).
- COD remittance/settlement workflow.
- MFA for admins.
- Saved addresses, bulk booking, exports.
- Rider app/GPS (out of scope).
- Route optimisation (out of scope).

Each backlog item requires a scope/estimate/change approval; none should be silently absorbed into the current timeline.
