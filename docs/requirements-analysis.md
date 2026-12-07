# ParcelPro — Requirements Analysis

**Source:** ParcelPro Client Project Brief v1.0, December 2026
**Client:** Bangla Express Courier Ltd.
**Status:** Draft for review

---

## 1. Executive summary

Bangla Express Courier Ltd. runs a branch-based courier network across Bangladesh. Bookings, branch movements and COD records are currently manual, customers must phone for status, management has no live operational view, and COD reconciliation is late and error-prone.

ParcelPro must replace the manual process with a responsive web application that supports four actors:

- **Visitor** — browse coverage, calculate a fee, track a parcel.
- **Customer** — register, book, pay, track, cancel eligible bookings and manage a profile.
- **Branch operator** — handle parcels connected to exactly one assigned branch.
- **Admin** — manage branches, staff and users, oversee all parcels and payments, and see business-wide totals.

The platform is a Phase 1 responsive website. Native apps, SMS/email parcel notifications, rider apps, GPS, bulk booking, automated refunds/invoicing, external integrations and route optimisation are explicitly out of scope.

At the client's indicative scale (10 branches today, 25+ in two years, 300–500 parcels/day, ~60% COD), the system does not need a large distributed architecture. It needs a well-modelled relational-style MongoDB schema, strict server-side authorization, an explicit parcel state machine, reliable payment confirmation and clean reporting. Overengineering should be avoided.

---

## 2. Source material and review caveat

| Item | Status |
|---|---|
| Client brief PDF | Found, read in full, and preserved in [`reference/`](./reference/) |
| Initial collections named | `users`, `branches`, `parcels`, `tracking_histories`, `payments` |
| Initial attribute list | **Supplied by the client on 2026-12-06**; compared field by field in [database-design.md](./database-design.md#23-field-by-field-comparison-with-the-original-schema) |
| Existing code | Minimal Express scaffold; only the `branches` module is partially implemented |

The original attribute list is now the baseline for the database review. Every original field is classified as Retained, Modified, Replaced or Removed, with a reason, and no attribute was silently removed. Q0 in [open-questions.md](./open-questions.md) is closed; any remaining schema decisions are tracked as Q-41 to Q-44.

---

## 3. Business context and success measures

### 3.1 Problems to solve

1. Status enquiries overload branch staff.
2. Management has no live visibility of parcels, branches or payments.
3. COD cash is reconciled late and is hard to trace.
4. Nobody can reliably see which branch last handled a parcel.
5. Customers cannot book or pay online and have no payment history.

### 3.2 Success measures from the brief

| Goal | Measure |
|---|---|
| Reduce status-enquiry calls | At least 60% fewer calls within 3 months of launch |
| Move bookings online | At least 40% of bookings online within 6 months |
| Accurate COD accounting | Every COD amount recorded against its parcel at delivery, visible to management the same day |
| Live management visibility | Parcel, branch and payment numbers available at any time without asking branches |
| Transparent tracking | Any person with a Tracking ID can see where a parcel is without calling |

### 3.3 Scale assumptions (indicative, to be confirmed)

| Dimension | Assumption |
|---|---|
| Active branches | ~10 today, 25+ within 2 years |
| Daily parcel volume | 300–500 |
| COD share | ~60% |
| Peak concurrency | Low; public tracking may spike after marketing |
| Geography | Bangladesh's 8 divisions and 64 districts |
| Currency | BDT (৳) |
| Reporting time zone | Asia/Dhaka (proposed; see open questions) |
| Launch language | English; Bangla may follow |

The architecture must handle this volume comfortably with a single API service and a properly indexed MongoDB database. No microservices, message broker or separate search cluster are justified in Phase 1.

---

## 4. Actors, access and data scope

| Actor | Authentication | Data scope | Primary capabilities |
|---|---|---|---|
| Visitor | None | Public, non-personal data only | See active branches and coverage, calculate fee, track by Tracking ID |
| Customer | Email/password or Google | Own profile and own parcels/payments only | Book, pay, track, cancel eligible bookings, view payment history |
| Branch operator | Staff account created by Admin; no public signup | Parcels connected to exactly one assigned branch | Branch dashboard, branch parcel views, receive/dispatch/deliver/fail/retry, record COD |
| Admin | Staff account; first Admin seeded by the development team | System-wide | Branches, operators, users, parcels, payments, dashboards, oversight cancellation |

**Role rule:** role is assigned and stored server-side. It must never be accepted from public signup, profile update, Google profile data or a client request body.

---

## 5. Functional requirements

Priority definitions from the brief:

- **Must** — required for launch.
- **Should** — important, can follow if time is short.
- Everything else in this document is a design consequence, not a new client requirement.

### 5.1 Public website

| ID | Requirement | Priority | Acceptance criteria / notes |
|---|---|---|---|
| PUB-01 | Landing page introduces the service, coverage across Bangladesh and active drop-off branches, with a quick Tracking ID search box | Must | Page loads without login; only active branches appear; tracking box accepts a Tracking ID and navigates to the public tracking result |
| PUB-02 | Branch locations shown on a map of Bangladesh, searchable by name, code, area or district | Should | Active branches only; search works by all four fields; map degrades gracefully if the map provider fails |
| PUB-03 | Fee calculator: enter origin, destination and weight; show delivery cost before booking | Must | Uses the exact rules in §6.1; calculation is server-side; invalid/over-limit weight is rejected; result includes a breakdown |
| PUB-04 | Public tracking page shows current status and delivery timeline | Must | Requires only a Tracking ID; shows only the fields allowed by §6.8; no customer, staff or payment data |
| PUB-05 | Password recovery | Must | Customer can request a reset email and set a new password; reset tokens expire and are single-use |

### 5.2 Authentication and profile

| ID | Requirement | Priority | Acceptance criteria / notes |
|---|---|---|---|
| AUTH-01 | Customer sign-up with email and password | Must | Creates a `CUSTOMER` only; duplicate email rejected; password rules enforced; session established or email verification required per policy |
| AUTH-02 | Customer sign-in with Google | Must | Google account maps to a customer account; role remains `CUSTOMER`; account linking rules are explicit |
| AUTH-03 | Login/logout and session management | Must | HttpOnly secure cookie; session expires; logout revokes it; suspended/deactivated users cannot use an existing session |
| AUTH-04 | Password reset | Must | Generic response for unknown emails to prevent enumeration; token single-use and expiring; reset revokes existing sessions |
| AUTH-05 | Profile: update name, phone number and profile picture | Must | Customer can update only their own profile; role/status/email are not editable through this endpoint; image type/size validated |
| AUTH-06 | Staff login; no public staff signup | Must | Operators/Admins cannot be created through public signup; staff accounts are provisioned by Admin (first Admin by seed script) |

### 5.3 Customer

| ID | Requirement | Priority | Acceptance criteria / notes |
|---|---|---|---|
| CUS-01 | Book a parcel: choose origin and destination branches; enter sender/receiver details, weight and description; choose Prepaid or COD; see cost before confirming | Must | Branches must be active; server recalculates price; Tracking ID generated; booking survives payment failure/abandonment; duplicate submission does not create two parcels |
| CUS-02 | My parcels: view all, search and filter, open full tracking timeline | Must | Only own parcels; filters by status/date/Tracking ID; timeline is read-only |
| CUS-03 | Pay online, including completing an unfinished payment | Must | Only own unpaid prepaid parcel; one successful payment per parcel; retry creates a new attempt; paid parcel cannot be charged again |
| CUS-04 | Cancel a booking not yet received at the branch | Must | Allowed only while status is `BOOKED`; only the owner; paid bookings move to a manual refund-pending state; cancelled parcel is terminal |
| CUS-05 | Payment history, including pending prepaid bookings | Should | Lists own online payments and COD collections with status and amount; pending prepaid bookings are visible |

### 5.4 Branch operator

| ID | Requirement | Priority | Acceptance criteria / notes |
|---|---|---|---|
| OPS-01 | Branch dashboard with counts for received, ready to send, arriving, out for delivery, delivered, failed and COD collected | Must | Counts are branch-scoped and reconcile to the parcel/payment records; no other branch data leaks into counts |
| OPS-02 | Branch parcel list with views: at branch now, incoming, booked here, destined here | Must | Only parcels connected to the operator's branch; search and pagination; view definitions are fixed and documented |
| OPS-03 | Handle parcels: receive at origin, send to destination, receive incoming, mark out for delivery, confirm delivery, record failed delivery with reason, retry | Must | Each action checks the operator's branch and the parcel's current status; invalid transitions are rejected; every action appends immutable history |
| OPS-04 | Collect COD at delivery | Must | COD delivery cannot complete unless collected cash is recorded and is not less than the amount due; collection is recorded once |
| OPS-05 | Record failed delivery with a reason and retry later | Must | Reason is mandatory and from the approved list; failed parcel stays at destination branch; retry is branch-scoped |

### 5.5 Admin

| ID | Requirement | Priority | Acceptance criteria / notes |
|---|---|---|---|
| ADM-01 | Main dashboard: customers, operators, branches, parcels, in transit, delivered, failed, prepaid revenue, pending prepaid, COD collected | Must | Totals have documented definitions; date filters optional but totals must be reproducible; Asia/Dhaka boundaries if daily |
| ADM-02 | Branch management: add, edit, activate/inactivate | Must | Branch code unique; only active branches selectable for bookings/operator assignment; deactivation does not delete history |
| ADM-03 | Operator management: create accounts, assign exactly one branch, change branch, suspend/reactivate | Must | No public operator signup; branch must be active; suspension revokes access immediately |
| ADM-04 | User management: search, filter by role/status, suspend, deactivate, reactivate | Must | Applies to customers and operators; last active Admin cannot be locked out; suspended user's existing sessions stop working |
| ADM-05 | Parcel oversight: see and inspect all parcels, cancel where rules allow | Must | Read-only inspection; cancellation follows the same state rules; no editing of tracking history |
| ADM-06 | Payment monitoring: all online payments and all COD amounts collected on delivered parcels | Must | Shows outcome, amount, parcel, customer, branch/collector and timestamps; no card data stored |

### 5.6 Payments

| ID | Requirement | Priority | Acceptance criteria / notes |
|---|---|---|---|
| PAY-01 | Prepaid: customer pays delivery charge online at booking via SSLCommerz | Must | Sandbox for development; live later; payment confirmed only by server-side gateway validation |
| PAY-02 | COD: receiver pays delivery charge plus any product amount collected on the sender's behalf at delivery | Must | Amount due is computed and stored; collection is recorded by the delivering branch; shortfall blocks delivery completion |
| PAY-03 | Failed/abandoned payment does not lose the booking and can be retried | Must | Parcel remains; retry uses a new attempt; no duplicate parcel |
| PAY-04 | Paid parcel cannot be charged again | Must | Server rejects initiation; database unique constraint backs it up |
| PAY-05 | Altered or repeated gateway notifications cannot create a false payment | Must | Signature/validation, amount/currency/transaction checks, event deduplication and idempotent processing |
| PAY-06 | Management can see every online payment and its outcome | Must | Admin payment list includes initiated, pending, paid, failed, cancelled and refund-pending records |

### 5.7 Tracking and history

| ID | Requirement | Priority | Acceptance criteria / notes |
|---|---|---|---|
| TRK-01 | Every parcel movement records date, time, place and actor | Must | History rows are append-only; no edit/delete API; actor is stored for internal audit but never exposed publicly |
| TRK-02 | Public tracking never shows phone, email, street address, staff identity or payment details | Must | Dedicated public projection/allow-list; automated test asserts forbidden fields are absent |
| TRK-03 | Customer can view the full timeline for their own parcel | Must | Ownership checked server-side; read-only |
| TRK-04 | History survives branch deactivation, operator reassignment and user deactivation | Must | References are retained; no cascade delete |

---

## 6. Business rules

These rules are extracted from the brief and expanded into implementable statements. Where the brief is unclear, the rule is marked **[TBD]** and linked to an open question.

### 6.1 Delivery charges

| Case | Charge |
|---|---|
| From Dhaka to Dhaka, up to 1 kg | ৳60 |
| Any other parcel (outside Dhaka on either end), up to 1 kg | ৳120 |
| Each extra kg above 1 kg | +৳20 |
| Partial kilogram | Charged as a full kilogram |

**Proposed formula (pending confirmation of what "Dhaka" means):**

```
billableKg = max(1, ceil(weightGrams / 1000))
base       = 6000 poisha  if origin.district == "Dhaka" AND destination.district == "Dhaka"
           = 12000 poisha otherwise
extraKg    = max(0, billableKg - 1)
fee        = base + (extraKg * 2000 poisha)
```

Examples:

| Weight | Route | Billable kg | Fee |
|---|---|---|---|
| 0.5 kg | Dhaka → Dhaka | 1 | ৳60 |
| 1 kg | Dhaka → Dhaka | 1 | ৳60 |
| 1.5 kg | Dhaka → Dhaka | 2 | ৳80 |
| 2.5 kg | Dhaka → Dhaka | 3 | ৳100 |
| 1 kg | Dhaka → Sylhet | 1 | ৳120 |
| 2.5 kg | Dhaka → Sylhet | 3 | ৳160 |

Rules:

- BR-01: Price is calculated on the server from the active pricing rule. A client-supplied amount is never trusted.
- BR-02: The fee is calculated from the origin and destination **branches' districts**, not from free-text receiver addresses, for booking. The public calculator may accept districts directly.
- BR-03: Pricing rules must be configurable without a code change. Each parcel stores a snapshot of the rule and calculated fee so later price changes do not alter historical records.
- BR-04: Weight is stored in grams and converted to billable kilograms as above. No floating-point money or weight is stored.
- BR-05: Maximum weight and any dimensional limits are **[TBD]** (see Q-04).

### 6.2 Payment options

- BR-06: `paymentMethod` is `PREPAID` or `COD` and is chosen at booking. It is immutable after booking; changing method requires cancellation and rebooking. **[TBD — confirm]**
- BR-07: Prepaid means the customer pays the **delivery charge** online at booking. A booking exists even when payment is incomplete.
- BR-08: COD means the receiver pays at delivery: **delivery charge + product amount collected on the sender's behalf**.
- BR-09: The product amount is not explicitly captured in the brief's booking description. The system needs a `codProductAmountPoisha` field at booking, or a documented alternative. **[TBD — Q-05]**
- BR-10: A COD delivery cannot be completed unless the collected cash is recorded and is not less than the amount due.
- BR-11: A payment is `PAID` only after server-side confirmation with SSLCommerz, never merely because the customer returned to a success URL.
- BR-12: A paid parcel cannot be charged again.
- BR-13: A payment that arrives after the parcel was cancelled must not reactivate the parcel; it becomes refund-pending/manual review.

### 6.3 Cancellation

- BR-14: A customer may cancel only before the parcel has been received at the origin branch — in this design, only while status is `BOOKED`.
- BR-15: Only the owning customer or an Admin may cancel.
- BR-16: After receipt at the branch, only Admin may cancel, and only while the rules allow. The exact allowed statuses are **[TBD — Q-11]**.
- BR-17: A cancelled parcel is terminal and can never be changed again.
- BR-18: A delivered parcel is terminal and can never be changed again.
- BR-19: Automated refunds are out of scope. Cancelling a paid parcel records a manual refund obligation; the refund itself is handled outside the system and recorded when confirmed. **[TBD — Q-11]**
- BR-20: Cancellation always appends a tracking-history entry with the actor and reason.

### 6.4 Accounts and access

- BR-21: Only customers may register publicly. Operators and Admins are never created through public signup.
- BR-22: Each operator belongs to exactly one branch and sees only that branch's parcels.
- BR-23: Suspension/deactivation takes effect immediately, even for a currently logged-in user.
- BR-24: A person must never see or change another person's data, or reach another role's pages, by changing a URL or request body.
- BR-25: The first Admin is created by the development team with client approval, via a one-time seed/setup process.
- BR-26: Role and status are server-owned fields and cannot be self-assigned.
- BR-27: Admin may not suspend/deactivate themselves or the last remaining active Admin (safety rule recommended; confirm).

### 6.5 Branches

- BR-28: Every branch has a unique code.
- BR-29: Only active branches can be chosen for new bookings or for assigning operators.
- BR-30: A branch can be inactivated but never hard-deleted while referenced by parcels, users or history.
- BR-31: Branch deactivation must not alter historical parcels or history. The treatment of in-flight parcels and assigned operators is **[TBD — Q-17]**.

### 6.6 Delivery failures

- BR-32: A failed delivery must always have a reason from: recipient unavailable, wrong address, recipient refused, phone unreachable, other.
- BR-33: A failed parcel stays at the destination branch and may be retried.
- BR-34: A failed attempt must not record a COD payment.
- BR-35: The maximum number of attempts and the eventual disposition after repeated failure are **[TBD — Q-15]**.

### 6.7 Parcel journey

1. Customer books online and receives a unique Tracking ID.
2. Customer drops the parcel at the origin branch (or hands it over).
3. Origin branch receives/scans it.
4. Origin branch sends it to the destination branch.
5. Destination branch receives it.
6. Destination branch sends it out for delivery.
7. Parcel is delivered (COD collected where applicable) **or** the attempt fails and is retried.
8. At any point before step 3, the customer may cancel.

If origin and destination are the same branch, the parcel goes from step 3 directly to step 6. Multi-hop routing is not described; Phase 1 assumes direct origin → destination. **[TBD — Q-10]**

Every movement records date, time, place and actor. These records are immutable.

### 6.8 Public tracking privacy

Allowed publicly:

- Tracking ID
- Current status
- Booking date and estimated delivery date
- Origin and destination **area** (not street address)
- Current branch (if any)
- History of movements (status, date/time, branch name/area/district)

Never allowed publicly:

- Customer name, phone, email
- Sender/receiver phone, email, street address
- Staff identities (operator IDs, names, emails)
- Payment details, amounts, transaction IDs
- Internal notes, failure notes containing personal data, audit metadata

### 6.9 Online payment safety

- BR-36: SSLCommerz is the gateway; sandbox in development, live later.
- BR-37: If the payment page is closed or fails, the booking remains and can be paid later without rebooking.
- BR-38: Paid parcels must not be charged again.
- BR-39: Only verified gateway confirmation counts as payment.
- BR-40: Altered or repeated notifications must not create or duplicate a payment.
- BR-41: Management can see every online payment and its outcome.

---

## 7. Non-functional requirements

| ID | Area | Requirement | Proposed measurable target |
|---|---|---|---|
| NFR-01 | Security | Protect staff/customer data; secrets and payment credentials never visible to users; every action authorised on the server | All endpoints have an explicit auth policy; security tests for IDOR/role escalation/branch scope pass |
| NFR-02 | Privacy | Public tracking reveals no personal data | Automated allow-list test; no PII in public API responses or logs |
| NFR-03 | Usability | Simple enough for branch staff with basic computer skills; works on mobile phones | Mobile-first layouts; operator flows completable in a few obvious steps; usability walkthrough with client |
| NFR-04 | Performance | Public tracking and fee calculator respond in about 3 seconds on a typical mobile connection | p95 < 3 s end-to-end from Bangladesh-like mobile profile; server p95 < 500 ms for these endpoints |
| NFR-05 | Reliability | No duplicate parcels, Tracking IDs or payments, even under concurrent use | Unique indexes, idempotency keys, conditional updates/transactions, concurrency tests |
| NFR-06 | Traceability | Full history of every parcel movement and every payment | Append-only history; payment event log; immutable tables; audit-friendly timestamps |
| NFR-07 | Growth | Continue to work at 25+ branches and higher daily volume | Stateless API, indexed queries, pagination, no N+1 per list; load test at 5× current volume |
| NFR-08 | Language | English at launch; Bangla may follow | User-facing strings centralised; no hard-coded copy in business logic |
| NFR-09 | Hosting | Online, accessible anywhere in Bangladesh, regular backups | Managed MongoDB with daily backups + restore test; HTTPS; monitoring/alerting |
| NFR-10 | Maintainability | Small team can operate it | Modular Express structure, TypeScript strict, Zod validation, tests, documented env/setup |
| NFR-11 | Compatibility | Responsive website (not native app) | Current Chrome/Safari/Firefox mobile and desktop; no native-only features |
| NFR-12 | Accessibility | Basic inclusive use | Semantic forms, labels, keyboard navigation, sufficient contrast (target WCAG 2.1 AA where practical) |
| NFR-13 | UI consistency | One component library and one set of design tokens across the public site and all three portals | shadcn/ui primitives in `client/src/components/ui/`, Tailwind tokens in `client/src/app/globals.css`; no one-off reimplementations of common controls (see §7.1) |

### 7.1 Frontend UI stack decision (recorded 2026-12-07)

The web application is built with **Next.js (App Router) + TypeScript + Tailwind CSS, using shadcn/ui as the component library.** This is a project decision by the owner; it does not change any functional requirement or phase.

| Aspect | Position |
|---|---|
| Component library | **shadcn/ui.** Components are copied into `client/src/components/ui/` and owned by this repository — reviewed, edited and versioned with the app rather than pulled as an opaque runtime dependency. |
| Adding components | New primitives (table, dialog, toast, tabs, …) are added on demand with the shadcn CLI (`npx shadcn add …`) so every portal shares the same building blocks. |
| Styling | Tailwind CSS with the tokens defined in `client/src/app/globals.css`. Components are customised by editing the copied source, not by stacking wrapper styles. |
| Accessibility | shadcn/ui primitives supply labels, focus states and keyboard behaviour that support NFR-12; any custom component must meet the same bar. |
| Scope | Public site, customer portal, operator portal and admin portal — one design system for all four actors (supports NFR-03 and NFR-13). |
| Effect on plan | No change to scope, phases or acceptance criteria. The Phase 7 design-system task builds on the components already in the repo; server-side authorisation and validation are unaffected by the UI library. |

---

## 8. MUST vs SHOULD

### 8.1 MUST for launch

- Public landing page with tracking search.
- Fee calculator.
- Public tracking with privacy protection.
- Password recovery.
- Customer email/password and Google authentication.
- Customer profile.
- Parcel booking (prepaid and COD).
- Customer parcel list and tracking timeline.
- Online prepaid payment, including retry of unfinished payment.
- Customer cancellation before branch receipt.
- Operator secure login, branch dashboard and branch-scoped parcel views.
- All parcel handling transitions and failure/retry.
- COD collection at delivery.
- Admin dashboard totals.
- Branch management.
- Operator management.
- User management with suspension/deactivation.
- Admin parcel oversight and allowed cancellation.
- Admin payment monitoring.
- SSLCommerz confirmation safety.
- Immutable tracking history.
- Immediate suspension enforcement.
- Unique Tracking IDs and payment protection.

### 8.2 SHOULD (after launch or if time permits)

- Branch locations on a map, searchable by name/code/area/district.
- Customer payment history view (including pending prepaid bookings).
- Admin audit log for sensitive actions (recommended internal control).
- Saved/structured addresses for customers.
- Exportable reports (not requested; would be an addition).
- Bangla localisation.
- Email/SMS notifications (explicitly out of Phase 1; do not add without a change request).
- Automated refunds/invoicing (explicitly out of Phase 1).

### 8.3 Explicitly out of scope

Native mobile apps; SMS/email parcel-update notifications; rider apps/live GPS; bulk/spreadsheet booking; automated refunds/invoicing; integrations with other couriers/e-commerce; delivery route optimisation.

Authentication-related email (password reset, staff invitation) is **not** the same as parcel-update notifications and is required to satisfy password recovery. The email provider is an open question.

---

## 9. Client acceptance criteria mapped to the plan

The client will accept the project when all of the following can be demonstrated:

| # | Client criterion | Where addressed | Delivery phase |
|---|---|---|---|
| 1 | New customer registers, books prepaid and COD, and prepaid completes through gateway sandbox | CUS-01, PAY-01/03, workflows | Phases 3, 5, 7 |
| 2 | Parcel moves through every stage handled by operators at the correct branches | OPS-01/02/03, state machine | Phases 4, 7 |
| 3 | COD delivered with cash recorded; failed delivery recorded and retried | OPS-04/05, payment/COD workflows | Phases 4, 7 |
| 4 | Visitor tracks publicly and sees no private information | PUB-04, TRK-02, security projection | Phases 3, 7 |
| 5 | Operator cannot see/change another branch's parcels; customer cannot reach staff/admin pages | RBAC/branch scope, security plan | Phases 1, 4, 7, 8 |
| 6 | Suspended user is blocked immediately | Session/status enforcement | Phases 1, 6, 8 |
| 7 | Admin sees correct totals, all parcels and all payments | ADM-01/05/06 | Phases 5, 6, 7 |
| 8 | System is live online and works on a mobile phone | Deployment, responsive UI | Phases 7, 8 |

---

## 10. Gaps, ambiguities and conflicts

The full question log is in [open-questions.md](./open-questions.md). The most consequential items are summarised here.

### 10.1 Schema baseline

- **The original schema attribute list is now available (Q0 resolved, 2026-12-06).** The field-by-field comparison is in [database-design.md](./database-design.md#23-field-by-field-comparison-with-the-original-schema). Any remaining schema decisions are the follow-ups Q-41 to Q-44.

### 10.2 Ambiguous business requirements

| # | Issue | Why it matters |
|---|---|---|
| A1 | What counts as "Dhaka" for pricing — Dhaka district, Dhaka city corporation area, or Dhaka division? | Changes fees and the interpretation of every quote |
| A2 | COD product amount is not captured in the booking requirements | COD amount due cannot be calculated; schema cannot be finalised |
| A3 | Admin cancellation after branch receipt: "only while the rules allow" is undefined | State machine and admin UI need exact allowed statuses |
| A4 | Refund process for paid cancellations | Money handling, payment statuses, admin workload |
| A5 | Pickup is mentioned in the business description but not in customer requirements | Could be a missing Must feature or a deliberate Phase 2 item |
| A6 | Maximum parcel weight, dimensions and prohibited items | Validation, pricing, operational safety |
| A7 | Weight verification/reweigh after drop-off | Fee adjustment workflow and payment correction |
| A8 | Estimated delivery date rule | Public tracking requires an estimated date but no SLA is given |
| A9 | Multi-hop branch transfers vs direct origin → destination | State model and history/transfer design |
| A10 | Proof of delivery (signature, photo, OTP, recipient name) | Dispute handling and operator workflow |
| A11 | COD remittance/reconciliation and payout of product amount to sender | Financial controls and reporting |
| A12 | Maximum delivery attempts and what happens after the last failure | Retry rules and terminal disposition |
| A13 | Branch deactivation with in-flight parcels/assigned operators | Operational continuity and access rules |
| A14 | Email verification policy for customers | Fraud/spam trade-off vs booking friction |
| A15 | Google login for staff accounts / account linking | Security and role assignment |
| A16 | Operator account creation and initial password/invite flow | Depends on email provider; security |
| A17 | Payment attempt expiry / how long an unpaid booking remains payable | Data lifecycle and customer UX |
| A18 | Reporting day boundary/time zone and whether dashboard totals are all-time or period-based | "Same day" COD visibility and correct totals |
| A19 | Whether customers can change email, and whether phone is verified/unique | Profile model and identity rules |
| A20 | Map provider, email provider and profile-image storage | External dependencies and secrets |

### 10.3 Conflicts and tensions

| # | Tension | Resolution proposed |
|---|---|---|
| C1 | "Every movement must record who did it" vs "public tracking must never show staff identities" | Store actor internally; public projection omits it. No conflict in the data model. |
| C2 | Cancellation "before received at branch" vs an online prepaid payment made at booking | A paid booking can still be cancelled while `BOOKED`; refund is manual. |
| C3 | "Public tracking current branch" vs a parcel in transit with no branch | Show "In transit from X to Y" instead of a misleading branch. |
| C4 | COD includes "product amount" vs booking form does not request it | Add an explicit COD product amount field (pending client approval). |
| C5 | Management wants COD visible "same day" vs batch reconciliation | Record COD at delivery in real time; remittance/settlement remains a separate process. |
| C6 | Small team / avoid overengineering vs security requirements | Keep a modular monolith, one database, explicit policies and tests — no microservices. |

### 10.4 Missing non-functional detail

- No explicit backup retention/RPO/RTO.
- No availability target.
- No browser support matrix.
- No load/concurrency target beyond the indicative volume.
- No data retention period for personal data.
- No legal/privacy compliance regime specified (Bangladesh context; confirm).
- No monitoring/on-call expectations.
- No localization requirement beyond "English first".

These are addressed with proposed defaults in the architecture and roadmap, but remain client decisions.

---

## 11. Assumptions used for planning (pending approval)

These are **not** confirmed requirements. They are explicit planning assumptions so the rest of the documentation can be concrete.

1. Phase 1 parcel routing is direct origin branch → destination branch. Same-branch delivery is supported. Multi-hop transfer is not.
2. "Dhaka" in the pricing rule means the district named Dhaka for both origin and destination.
3. The customer enters a COD product amount at booking; delivery fee is added automatically. The amount may be zero for documents.
4. A customer may cancel only while `BOOKED`; Admin may cancel non-terminal parcels subject to a documented status list.
5. Automated refunds are not built. Cancelling a paid parcel records a manual refund obligation.
6. Delivery failures have no hard maximum in Phase 1; operators can retry. A policy can be added later.
7. The public calculator works by district; booking uses branch districts.
8. Public tracking uses a high-entropy Tracking ID as the access secret, with rate limiting.
9. Staff accounts are created by Admin with a temporary credential and forced password change, or an invite/reset flow; the exact flow is an open question.
10. Better Auth runs in the Express API, and production serves web and API on one origin.
11. MongoDB is a replica set (Atlas or equivalent), enabling transactions for critical multi-document writes.
12. Reporting uses Asia/Dhaka for day boundaries; storage is UTC.
13. Email is available for password reset and staff invitations; parcel notifications remain out of scope.
14. The first Admin is created by a one-time seed/setup command, not public signup.
15. The client will provide SSLCommerz sandbox credentials, a domain, and a decision on map/email/image providers before the relevant phases.

---

## 12. Glossary

| Term | Meaning |
|---|---|
| Branch | A physical courier office. Has a unique code, district, area and active status. |
| Operator | Branch staff member assigned to exactly one branch. |
| Customer | Registered sender who books parcels. |
| Admin | Management user with system-wide access. |
| Tracking ID | Public, unique, high-entropy identifier for a parcel. |
| Prepaid | Delivery charge paid online at booking. |
| COD | Cash on Delivery; receiver pays delivery charge plus product amount at delivery. |
| COD due | Delivery fee + product amount to collect. |
| Billable kg | Weight rounded up to the next whole kilogram, minimum 1 kg. |
| History / event | Append-only record of a parcel action with time, place and actor. |
| Branch scope | The set of parcels an operator may access because their branch is origin, destination or current custodian. |
| Terminal state | `DELIVERED` or `CANCELLED`; no further changes. |
| Manual refund | Refund handled outside the system; system records the obligation/status only. |
| Poisha | 1/100 of a Bangladeshi Taka. Money is stored as integer poisha. |
