# ParcelPro — Open Questions & Decisions Log

**Status:** Open for client review
**Purpose:** Record every requirement that is missing, ambiguous, conflicting or dependent on a client decision. Do not treat the proposed defaults as approved requirements.

---

## How to use this document

- **Status:** `OPEN` (needs client decision), `PROPOSED` (a default is suggested for planning), `ACCEPTED` (client approved), `RESOLVED` (answered and reconciled into the docs), `DEFERRED` (post-launch).
- **Blocks:** the phase that cannot be completed safely without the answer. A question may be non-blocking if the proposed default is explicitly accepted.
- The client's brief says questions will be answered within two working days.
- Once answered, record the decision in §5 and update the affected documents.
- Proposed defaults exist so the team can plan; they are **not** silent assumptions.

**Priority:** **P0** = must resolve before the named phase; **P1** = resolve during the phase; **P2** = can follow after launch.

---

## 1. Critical / schema questions

### Q0 — Original schema attribute list (RESOLVED)

| | |
|---|---|
| **Question** | The request referred to an initial list of collections and attributes. Only the collection names (`users`, `branches`, `parcels`, `tracking_histories`, `payments`) and a partial `branches` model were present in the workspace. Please provide the original attribute list (or confirm it does not exist). |
| **Resolution** | The client supplied the full original attribute list on **2026-12-06**. A field-by-field comparison is now recorded in [database-design.md](./database-design.md#23-field-by-field-comparison-with-the-original-schema). Every original field is classified as Retained, Modified, Removed or Replaced, with a reason. No original attribute was silently removed. |
| **Follow-ups** | `category` taxonomy (Q-41), `employeeId` format/uniqueness (Q-42), gateway ID mapping (Q-43), declared-value policy (Q-44). |
| **Status / priority** | RESOLVED · — |
| **Blocks** | None. Q0 is closed; the follow-ups above are tracked separately. |

**Note:** The brief PDF itself was found in the system trash and copied to `docs/reference/` for preservation. If that was not intended, please confirm.

---

## 2. Pricing and booking

### Q-01 — What does "Dhaka" mean for pricing?

| | |
|---|---|
| **Question** | The brief says "sent from and to Dhaka" for the ৳60 rate. Does this mean Dhaka district, Dhaka city corporation area, or Dhaka division? |
| **Why it matters** | Changes fees for Gazipur, Narayanganj, Savar and other Dhaka-division locations; affects every quote and historical fee. |
| **Proposed default** | Both origin and destination branch districts must equal the district named "Dhaka". Store the district name in the active pricing rule so it is configurable. |
| **Status / priority** | OPEN · P0 |
| **Blocks** | Phase 2 (pricing) |

### Q-02 — Fee source and public calculator inputs

| | |
|---|---|
| **Question** | Should the fee be based on branch districts or the receiver's address? Should the public calculator ask for districts or branches? |
| **Why it matters** | Determines the API contract and whether a receiver outside the destination branch's district is priced differently. |
| **Proposed default** | Booking uses origin/destination **branch districts**. The public calculator accepts district pairs (or branch IDs as a convenience). Receiver address does not change the fee in Phase 1. |
| **Status / priority** | OPEN · P0 |
| **Blocks** | Phase 2/3 |

### Q-03 — Is pickup in Phase 1?

| | |
|---|---|
| **Question** | The business description says customers can "drop parcels at a branch or arrange pick-up", but the customer requirements only describe choosing drop-off and destination branches. Is pickup required at launch? |
| **Why it matters** | Pickup adds address scheduling, pickup assignment, possibly rider/operator workflows and new statuses. It is not in the Must list. |
| **Proposed default** | Phase 1 is drop-off only. Pickup is a post-launch change request unless the client confirms it as a Must. |
| **Status / priority** | OPEN · P0 (scope) |
| **Blocks** | Phase 3 |

### Q-04 — Maximum weight, dimensions and prohibited items

| | |
|---|---|
| **Question** | What is the maximum parcel weight and size? Are there prohibited items or a declared-value limit? |
| **Why it matters** | Booking validation, pricing, operational safety and liability. The brief only says "small-to-medium parcels". |
| **Proposed default** | Max 30 kg; longest side ≤ 120 cm; prohibited-items list displayed at booking; client to confirm. Store max weight in the pricing rule so it can change. |
| **Status / priority** | OPEN · P0 |
| **Blocks** | Phase 2/3 |

### Q-05 — How is the COD product amount captured?

| | |
|---|---|
| **Question** | COD is "delivery charge plus any product amount we collect on the sender's behalf", but the booking requirements do not mention entering a product amount. How does the customer specify it? Is there a cap? |
| **Why it matters** | Without this field the COD amount due cannot be calculated; the schema, booking form and delivery validation depend on it. |
| **Proposed default** | Add `codProductAmountPoisha` to booking (required for COD, ≥ 0, cap to be agreed). For prepaid it is 0. Delivery fee is added server-side. |
| **Status / priority** | OPEN · P0 |
| **Blocks** | Phase 3 (booking) |

### Q-06 — Required sender/receiver fields and address structure

| | |
|---|---|
| **Question** | Which fields are mandatory for sender and receiver? Is the sender always the customer, or can they book for someone else? Should addresses be structured (division/district/area/street) or free text? |
| **Why it matters** | Form design, validation, public-tracking privacy (area/district only) and search. |
| **Proposed default** | Sender and receiver each require name, phone, address line, area, district, division. Sender is prefilled from the profile but stored as a per-parcel snapshot. Booking for someone else is allowed. No receiver email. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 3 |

### Q-07 — Weight verification and reweigh

| | |
|---|---|
| **Question** | Is the customer-declared weight final, or does the branch weigh the parcel? If the actual weight differs, who pays the difference and how? |
| **Why it matters** | Fee accuracy, COD amount, additional payment flow and operator workflow. |
| **Proposed default** | Phase 1 uses declared weight; no reweigh workflow. If the client requires reweigh, add a verified-weight step and an adjustment payment before dispatch. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 3/4 |

### Q-08 — Estimated delivery date / SLA

| | |
|---|---|
| **Question** | Public tracking must show an estimated delivery date, but the brief gives no SLA. What is the estimate for same-district vs different-district deliveries? Are weekends/holidays counted? |
| **Why it matters** | A required public field; customer expectations; possible delay/failure reporting. |
| **Proposed default** | Same district: 1 business day; different district: 2–3 business days; calculate at booking in Asia/Dhaka; exclude Fridays/holidays only if confirmed. Store as a date, not a promise. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 3 |

### Q-09 — Proof of delivery

| | |
|---|---|
| **Question** | What proof is required at delivery — recipient name, signature, photo, OTP, or just operator confirmation? |
| **Why it matters** | Dispute handling, operator UI, privacy (photos may contain PII), and fraud controls. |
| **Proposed default** | Phase 1: operator confirms delivery and records the collected COD amount; no signature/photo/OTP. A private note is optional. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 4 |

### Q-10 — Direct vs multi-hop branch transfers

| | |
|---|---|
| **Question** | Does a parcel always travel origin → destination, or can it pass through hub/intermediate branches? The brief says "moved between branches until it reaches the receiver". |
| **Why it matters** | State model, history/transfer design, operator actions and dashboard views. |
| **Proposed default** | Phase 1 is direct origin → destination; same-branch is supported. History already stores from/to branch, so multi-hop can be added later. |
| **Status / priority** | OPEN · P0 |
| **Blocks** | Phase 4 |

### Q-41 — Parcel category taxonomy

| | |
|---|---|
| **Question** | The original `parcels.category` field has no defined values. Is it a free-text label, a fixed list (document, apparel, electronics, food, fragile, other), and does it affect pricing, prohibited items or handling? |
| **Why it matters** | The field is retained for compatibility, but without a taxonomy it cannot be validated or used reliably for filtering/reporting. |
| **Proposed default** | Keep `category` optional at launch with a small controlled list (`DOCUMENT`, `PARCEL`, `FRAGILE`, `ELECTRONICS`, `APPAREL`, `FOOD`, `OTHER`) and do not price by category. Confirm the list before Phase 3. |
| **Status / priority** | OPEN · P2 |
| **Blocks** | Phase 3 (validation/UI only) |

### Q-44 — Declared value, liability and cap

| | |
|---|---|
| **Question** | Is `declaredValue` required at booking? Is it used only for liability/claims, or does it affect pricing? Is there a maximum declared value? |
| **Why it matters** | The original field is a free-text `String`; the proposed schema converts it to integer poisha. Required/optional and any cap are business decisions. |
| **Proposed default** | Optional `declaredValuePoisha` (≥ 0), used for liability reference only, no pricing effect; cap to be agreed. Claims workflow remains out of scope (Q-40). |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 3 |

---

## 3. Cancellation, payments and COD

### Q-11 — Admin cancellation statuses and refunds

| | |
|---|---|
| **Question** | The brief says Admin may cancel "only while the rules allow" but does not define the statuses. What happens to a paid parcel when it is cancelled? Who refunds, how, and when? |
| **Why it matters** | State machine, admin actions, payment statuses and customer messaging. Automated refunds are out of scope, so a manual process is required. |
| **Proposed default** | Admin may cancel `BOOKED`, `RECEIVED_AT_ORIGIN`, `IN_TRANSIT`, `RECEIVED_AT_DESTINATION`, `DELIVERY_FAILED`; not `OUT_FOR_DELIVERY`, `DELIVERED` or `CANCELLED`. Paid cancellations become `REFUND_PENDING`; refund is manual and marked `REFUNDED` with a reference. |
| **Status / priority** | OPEN · P0 |
| **Blocks** | Phase 3/5/6 |

### Q-12 — Payment attempt expiry and unpaid booking lifetime

| | |
|---|---|
| **Question** | How long can a prepaid booking remain unpaid and payable? When does a pending gateway attempt become stale? Can an old unpaid booking be auto-cancelled? |
| **Why it matters** | Customer UX, admin workload, gateway reconciliation, data lifecycle. |
| **Proposed default** | Booking remains payable until the customer or Admin cancels. A gateway attempt older than 24 hours is treated as stale for display/reconciliation but can be retried; no automatic cancellation in Phase 1. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 5 |

### Q-13 — COD remittance and payout to sender

| | |
|---|---|
| **Question** | How is COD cash remitted from branches to HQ, and how is the product amount paid to the sender? Is there a settlement/reconciliation workflow, or only recording? |
| **Why it matters** | Financial controls, reporting, possible new settlement collections/screens. The brief only requires recording at delivery and management visibility. |
| **Proposed default** | Phase 1 records COD collection with branch/operator/time and gives admin/branch reporting. Full remittance/settlement and sender payout are post-launch unless confirmed as Must. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 4/6 |

### Q-32 — Can the payment method change after booking?

| | |
|---|---|
| **Question** | Can a customer switch a parcel from COD to prepaid (or vice versa) after booking? |
| **Why it matters** | Fees, COD amount, payment state and cancellation rules. |
| **Proposed default** | `paymentMethod` is immutable after booking. To change, cancel (while eligible) and rebook. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 3 |

### Q-38 — COD overpayment, change and receipts

| | |
|---|---|
| **Question** | If the receiver pays more than the amount due, is that allowed? Should the operator record the cash received and the change given? Are printed/online receipts required? |
| **Why it matters** | Cash reconciliation, operator UI, customer trust. |
| **Proposed default** | Allow collected ≥ due; store amount due and amount collected; difference is change. No printed receipt in Phase 1; customer can see payment status. A receipt is a post-launch enhancement. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 4 |

### Q-43 — SSLCommerz identifier mapping and `transactionId` semantics

| | |
|---|---|
| **Question** | The original payments schema used `transactionId: ObjectId`. Should `transactionId` store our merchant transaction ID (`tran_id`), the bank transaction ID (`bank_tran_id`), or a separate internal reference? Which other gateway identifiers must be persisted (`val_id`, `bank_tran_id`, card type/brand, risk level)? |
| **Why it matters** | Gateway identifiers are opaque strings, not MongoDB references. The type decision is settled (**String**; see [database-design.md](./database-design.md#55-payments)), but the exact mapping affects the payment API and reconciliation. |
| **Proposed default** | `transactionId` = our generated merchant `tran_id` (String, unique sparse, null for COD); `gateway.validationId` = `val_id`; `gateway.bankTransactionId` = `bank_tran_id`; also store card type/brand, risk level, gateway amount/currency/status. Confirm with the SSLCommerz integration in Phase 5. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 5 |

---

## 4. Accounts, access and branches

### Q-14 — Email verification policy

| | |
|---|---|
| **Question** | Must customers verify their email before booking? Must staff accounts be verified? |
| **Why it matters** | Fraud/spam prevention vs booking friction; password reset depends on email. |
| **Proposed default** | Email verification optional for customers at launch (but reset works); required for staff accounts. Revisit if abuse appears. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 1 |

### Q-15 — Staff Google login and account linking

| | |
|---|---|
| **Question** | Should operators/admins be able to sign in with Google? What happens if a staff email already exists as a customer, or a customer later becomes staff? |
| **Why it matters** | Account takeover/linking risk; role assignment; staff onboarding. |
| **Proposed default** | Google sign-in is enabled for customers only. Staff use email/password accounts created by Admin. Account linking for staff is a controlled admin action, not automatic. |
| **Status / priority** | OPEN · P0 (security) |
| **Blocks** | Phase 1 |

### Q-16 — Operator credential provisioning

| | |
|---|---|
| **Question** | When Admin creates an operator, how do they receive their initial password — temporary password by email, invite/reset link, or in-person? Is a forced password change required? |
| **Why it matters** | Security and dependence on the email provider; operator onboarding. |
| **Proposed default** | Admin creates the account; system emails a one-time invite/reset link; operator sets a password and must change it on first login. Fallback: temporary password delivered out-of-band. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 1/6 |

### Q-17 — Branch deactivation and assigned operators

| | |
|---|---|
| **Question** | When a branch is deactivated, what happens to its operators and in-flight parcels? Can they still log in/act? Are parcels auto-reassigned or held? |
| **Why it matters** | Operational continuity, access control, in-flight parcel routing. |
| **Proposed default** | Deactivation blocks new bookings and operator assignments; assigned operators can log in but cannot perform parcel actions for the inactive branch; Admin must reassign operators and resolve/reassign in-flight parcels. No auto-cancel. |
| **Status / priority** | OPEN · P0 (operations) |
| **Blocks** | Phase 4/6 |

### Q-31 — Email change, phone verification and uniqueness

| | |
|---|---|
| **Question** | Can customers change their email? Is phone verification required? Must phone numbers be unique across users? |
| **Why it matters** | Identity, account recovery, duplicate accounts, search. |
| **Proposed default** | Email change not in Phase 1. Phone optional, validated but not verified or unique. Add verification/uniqueness later if fraud requires it. |
| **Status / priority** | OPEN · P2 |
| **Blocks** | Phase 1/7 |

### Q-33 — Can Admin perform operational parcel transitions?

| | |
|---|---|
| **Question** | The brief gives Admin oversight and cancellation, not branch handling. Should Admin be able to receive/dispatch/deliver parcels? |
| **Why it matters** | Role matrix, audit, branch accountability. |
| **Proposed default** | No. Admin inspects and cancels; normal transitions require an operator at the relevant branch. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 6 |

### Q-42 — `employeeId` format, uniqueness and scope

| | |
|---|---|
| **Question** | The original `users` schema included `employeeId`. Is it required for all staff, unique across the company, and what format does it use? Can customers ever have one? |
| **Why it matters** | The field is retained, but `employeeId` is not a natural key for customers. A bad uniqueness rule would block customer signup or staff rehiring. |
| **Proposed default** | Optional for `CUSTOMER`, required for `OPERATOR`/`ADMIN` once HR provides the format; unique sparse across users; uppercase/trimmed; 2–30 chars. No customer-facing display. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 1/6 |

### Q-39 — Shared branch devices and session timeout

| | |
|---|---|
| **Question** | Do operators share branch computers/tablets? What session timeout and logout policy is required? |
| **Why it matters** | Unauthorized use of a logged-in staff session; audit attribution. |
| **Proposed default** | 8-hour idle / 12-hour absolute for staff; no "remember me"; prominent logout; one operator per session. |
| **Status / priority** | OPEN · P2 |
| **Blocks** | Phase 7 |

---

## 5. Operations, reporting and data

### Q-18 — Reporting time zone and dashboard totals

| | |
|---|---|
| **Question** | Should "today"/COD "same day" use Asia/Dhaka? Are dashboard totals all-time, today, or a selected range? |
| **Why it matters** | Different screens could show different numbers; COD reconciliation. |
| **Proposed default** | Store UTC, report in Asia/Dhaka. Dashboard shows all-time totals plus an optional date range; "today" uses Asia/Dhaka midnight-to-midnight. Document every metric. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 6 |

### Q-22 — Maximum delivery attempts and disposition

| | |
|---|---|
| **Question** | How many delivery attempts are allowed? What happens after the last failure — return to sender, admin cancellation, hold? |
| **Why it matters** | State machine, operator UI, fees/refunds, customer communication. |
| **Proposed default** | 3 attempts, then Admin review. No automatic return-to-sender in Phase 1; Admin decides/cancels with a reason. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 4 |

### Q-23 — Data retention, account deletion and PII policy

| | |
|---|---|
| **Question** | How long should personal data, parcel records, payments, audit logs and backups be retained? What should happen when a customer asks to delete their account? |
| **Why it matters** | Privacy/legal compliance, history integrity, storage. Business records should not be silently deleted. |
| **Proposed default** | Retain parcel/payment/history records; deactivate accounts instead of hard delete; keep backups 30 days; document a privacy policy. Legal review required. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 8 |

### Q-35 — Import of existing registers/spreadsheets

| | |
|---|---|
| **Question** | Does the client need existing bookings/COD records migrated into ParcelPro? |
| **Why it matters** | Data cleanup, historical timestamps, Tracking ID assignment, reconciliation. Not mentioned in the brief. |
| **Proposed default** | Not in Phase 1. Treat as a separate migration project if required; do not invent historical events. |
| **Status / priority** | OPEN · P2 |
| **Blocks** | Phase 8 |

### Q-36 — Language and localisation

| | |
|---|---|
| **Question** | Is English-only acceptable at launch, with Bangla later? Are Bangla dates/numbers/currency required? |
| **Why it matters** | UI copy architecture and testing. |
| **Proposed default** | English at launch; centralise copy to allow Bangla later. |
| **Status / priority** | OPEN · P2 |
| **Blocks** | Phase 7 |

### Q-37 — Notifications scope confirmation

| | |
|---|---|
| **Question** | Confirm that SMS/email parcel status notifications are out of Phase 1. Authentication emails (password reset, staff invite) are still required. |
| **Why it matters** | Scope and provider integration. |
| **Proposed default** | No parcel notifications in Phase 1; auth emails only. |
| **Status / priority** | OPEN · P0 (scope) |
| **Blocks** | Phase 0 |

### Q-40 — Lost/damaged parcel handling

| | |
|---|---|
| **Question** | What should happen if a parcel is lost or damaged? Is there a claims/insurance workflow? |
| **Why it matters** | New states, compensation, audit. Not described in the brief. |
| **Proposed default** | Out of scope for Phase 1; Admin can cancel with a reason and a note, but no claims workflow. |
| **Status / priority** | OPEN · P2 |
| **Blocks** | Phase 4/6 |

---

## 6. Security and technical providers

### Q-19 — Map provider and branch coordinates

| | |
|---|---|
| **Question** | Which map provider should be used (Google Maps, Leaflet/OpenStreetMap, Mapbox)? Who supplies coordinates for branches? |
| **Why it matters** | API keys, cost, privacy, map quality in Bangladesh. Map is a Should feature. |
| **Proposed default** | Leaflet + OpenStreetMap (no key/cost) with manually entered coordinates; fall back to a list if coordinates are missing. |
| **Status / priority** | OPEN · P2 |
| **Blocks** | Phase 7 |

### Q-20 — Email provider and sender domain

| | |
|---|---|
| **Question** | Which email provider/domain sends password reset and staff invitation emails? Who manages SPF/DKIM/DMARC? |
| **Why it matters** | Password recovery is Must; deliverability and security. |
| **Proposed default** | A reputable transactional provider (e.g. Resend/SES/SendGrid) on a client-owned domain with SPF/DKIM/DMARC. |
| **Status / priority** | OPEN · P0 |
| **Blocks** | Phase 1 |

### Q-21 — Profile image storage

| | |
|---|---|
| **Question** | Where should profile pictures be stored (Cloudinary, S3, other)? Are they public or private? What size/type limits? |
| **Why it matters** | Security, cost, URLs, privacy. |
| **Proposed default** | Cloudinary or S3 with signed/controlled uploads; JPEG/PNG/WebP; max 2 MB; re-encode; no SVG; restrict public exposure. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 1/7 |

### Q-24 — Hosting, domain and gateway URLs

| | |
|---|---|
| **Question** | Which hosting/domain will be used? Can staging be publicly reachable for SSLCommerz IPN and OAuth callbacks? Who owns DNS/TLS? |
| **Why it matters** | Cookie/OAuth/gateway configuration and go-live. |
| **Proposed default** | One origin with reverse proxy (`/` Next.js, `/api` Express), managed MongoDB, public HTTPS staging, client-owned domain. |
| **Status / priority** | OPEN · P0 |
| **Blocks** | Phase 0/8 |

### Q-25 — Tracking ID format and extra verification

| | |
|---|---|
| **Question** | Does the client require a specific Tracking ID format/branding? Should public tracking require the receiver's phone last digits in addition to the Tracking ID? |
| **Why it matters** | Privacy/enumeration vs ease of use; customer communication. |
| **Proposed default** | `BEC-` + 12 Crockford Base32 characters (~60 bits), no extra verification, rate-limited. The ID itself is the public access secret. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 3 |

### Q-26 — Admin MFA, IP restrictions and role granularity

| | |
|---|---|
| **Question** | Is one `ADMIN` role sufficient, or are there super-admin/manager distinctions? Is MFA or IP allow-listing required for admin accounts? |
| **Why it matters** | Security posture and admin UX. The brief names only Admin. |
| **Proposed default** | Single `ADMIN` role for Phase 1; MFA/IP allow-listing recommended post-launch; no role-change UI. |
| **Status / priority** | OPEN · P2 |
| **Blocks** | Phase 6/8 |

### Q-27 — Application-level PII encryption

| | |
|---|---|
| **Question** | Is MongoDB Atlas encryption at rest + access controls sufficient, or is field-level encryption required for phone/address? |
| **Why it matters** | Security vs search complexity/performance; compliance. |
| **Proposed default** | Atlas encryption at rest + least privilege + API masking; no application-level field encryption initially. Revisit if the client's policy requires it. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 8 |

### Q-28 — Security testing and penetration test

| | |
|---|---|
| **Question** | Is an external penetration test required before go-live? Who commissions it and what evidence does the client need? |
| **Why it matters** | Acceptance and budget; security assurance. |
| **Proposed default** | Internal security checklist + targeted review before launch; external pen test recommended before or shortly after go-live. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 8 |

### Q-29 — Database hardening for immutable history

| | |
|---|---|
| **Question** | Is a database-level append-only role for `tracking_histories` required, or is application-level immutability + no endpoints sufficient? |
| **Why it matters** | The brief says history must never be edited/deleted; DB-level enforcement is stronger but adds operational complexity. |
| **Proposed default** | Application-level immutability (no routes, model guards, transactions) for Phase 1; add a restricted DB role if operationally feasible. |
| **Status / priority** | OPEN · P2 |
| **Blocks** | Phase 8 |

### Q-30 — Search fields and PII search

| | |
|---|---|
| **Question** | Which fields must be searchable for customers, operators and admins? Must admins search by receiver phone or customer email? |
| **Why it matters** | Index design, privacy, and whether phone encryption/hashing is feasible. |
| **Proposed default** | Customer: Tracking ID/description. Operator: Tracking ID/receiver name/phone (branch-scoped). Admin: Tracking ID/customer email/receiver phone. Do not allow unrestricted PII search. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 7 |

### Q-34 — Pricing rule update authority and UI

| | |
|---|---|
| **Question** | Who can change prices? Is an admin UI required, or is a controlled seed/ops update acceptable? Must changes be audited? |
| **Why it matters** | The brief says pricing should be easy to update; financial control. |
| **Proposed default** | Versioned `pricing_rules`; launch update via reviewed seed/ops script; optional admin UI later; every activation audited. |
| **Status / priority** | OPEN · P1 |
| **Blocks** | Phase 2/6 |

---

## 7. Decisions log

Record client decisions here as they are made. Do not mark a question `ACCEPTED` without a named decision-maker and date.

| ID | Decision | Decided by | Date | Impacted docs |
|---|---|---|---|---|
| Q0 | Original collection/attribute list supplied and field-by-field comparison completed. | Client | 2026-12-06 | database-design.md, open-questions.md, README.md, requirements-analysis.md |
| D1 | Frontend UI is built with **shadcn/ui** on Next.js (App Router) + TypeScript + Tailwind CSS; components are copied into `client/src/components/ui/` and extended via the shadcn CLI. | Project owner | 2026-12-07 | requirements-analysis.md, system-architecture.md, development-roadmap.md, README.md |

---

## 8. Assumptions used in the current plan

These are already documented in [requirements-analysis.md](./requirements-analysis.md#11-assumptions-used-for-planning-pending-approval). They are repeated here so they can be explicitly accepted or rejected:

1. Direct origin → destination routing in Phase 1.
2. "Dhaka" means Dhaka district.
3. COD product amount is captured at booking.
4. Customer cancellation only while `BOOKED`; Admin cancellation status list proposed in Q-11.
5. Manual refunds only; no automated refund.
6. No hard delivery-attempt limit until confirmed.
7. Public calculator by district; booking by branch districts.
8. Tracking ID is a high-entropy public bearer secret.
9. Staff accounts provisioned by Admin; no public staff signup.
10. Better Auth runs in Express; one-origin production.
11. MongoDB replica set with transactions.
12. Asia/Dhaka reporting; UTC storage.
13. Email available for password reset/invitations; parcel notifications out of scope.
14. First Admin seeded, not public.
15. Client provides gateway/OAuth/domain/provider credentials before the relevant phase.

---

## 9. Blocking summary

| Phase | Questions that should be answered or explicitly defaulted |
|---|---|
| Phase 0 / approval | Q-03, Q-10, Q-15, Q-20, Q-24, Q-37 |
| Phase 1 | Q-14, Q-16, Q-17, Q-21, Q-27, Q-29, Q-31, Q-42 |
| Phase 2 | Q-01, Q-02, Q-04, Q-34 |
| Phase 3 | Q-05, Q-06, Q-08, Q-11, Q-25, Q-32, Q-41, Q-44 |
| Phase 4 | Q-07, Q-09, Q-13, Q-22, Q-38, Q-40 |
| Phase 5 | Q-11, Q-12, Q-24, Q-43 |
| Phase 6 | Q-18, Q-26, Q-28, Q-30, Q-33 |
| Phase 7 | Q-19, Q-21, Q-31, Q-36, Q-39 |
| Phase 8 | Q-23, Q-28, Q-29, Q-35 |

The team can proceed with proposed defaults only when the client explicitly accepts them. Until then, the affected phase is not considered approved.

> **Review note (2026-12-06):** §9 lists Q-17, Q-27 and Q-29 as Phase 1 blockers, but their individual entries in §4/§6 say Phase 4/6, Phase 8 and Phase 8. The reconciled position is in §10.3 below. No entry in §9 has been changed without a decision.

---

## 10. Pre-Phase-1 review (2026-12-06)

Review of Q-41–Q-44 and every question currently listed as blocking Phase 1. For each: the impact of leaving it unanswered, the realistic choices, a recommended default, and whether it genuinely blocks. **Nothing in this section is approved** — a default becomes a requirement only when recorded in §7 with a named decision-maker and date.

### 10.1 Q-41–Q-44 (follow-ups on the original schema)

#### Q-41 — Parcel category taxonomy

| | |
|---|---|
| **Impact if unanswered** | `parcels.category` cannot be validated, filtered or reported on; a free-text field invites inconsistent values. No effect on pricing (the design never prices by category) and no effect on Phases 0–2. |
| **Choices** | (a) fixed enum of allowed values; (b) free text; (c) drop the field. |
| **Recommended default** | (a) optional enum — `DOCUMENT`, `PARCEL`, `FRAGILE`, `ELECTRONICS`, `APPAREL`, `FOOD`, `OTHER` — no pricing, prohibited-item or handling effects. Confirm the exact list with the client before Phase 3 validation/UI. |
| **Blocking status** | **Not blocking Phase 1.** Blocks Phase 3 only (booking validation and UI). [database-design.md](./database-design.md#53-parcels) already stores it as "controlled taxonomy pending Q-41". |

#### Q-42 — `employeeId` format, uniqueness and scope

| | |
|---|---|
| **Impact if unanswered** | The `users` schema and its indexes are built in Phase 1. Without a format, "required for staff" cannot be enforced, but the field and a **unique sparse** index can safely exist while optional for everyone. A wrongly-guessed uniqueness rule (e.g. required for all users) would break customer signup or staff rehiring. |
| **Choices** | (a) optional for customers, required for staff once HR gives a format, unique sparse; (b) omit the field until HR defines it; (c) required for all users (not recommended). |
| **Recommended default** | (a) — optional for `CUSTOMER`, required for `OPERATOR`/`ADMIN` only once the format is confirmed, unique sparse, uppercase/trimmed, 2–30 chars, never displayed to customers. |
| **Blocking status** | **Partially blocking Phase 1.** The Phase 1 schema/index decision can proceed on the default (field optional, sparse unique index). The "required for staff" rule is only enforced when the format is known — needed by Phase 6 (admin user management), not before. |

#### Q-43 — SSLCommerz identifier mapping and `transactionId` semantics

| | |
|---|---|
| **Impact if unanswered** | The type question is already settled (`payments.transactionId` stays `String`). What remains is which gateway values are persisted where (`tran_id`, `bank_tran_id`, `val_id`, card type/brand, risk level). Affects the payment API shape and reconciliation reports. |
| **Choices** | (a) `transactionId` = our merchant `tran_id`, gateway extras nested under `gateway.*`; (b) `transactionId` = bank/gateway ID; (c) separate internal reference plus both gateway IDs. |
| **Recommended default** | (a) — `transactionId` = generated merchant `tran_id` (String, unique sparse, `null` for COD); `gateway.validationId` = `val_id`; `gateway.bankTransactionId` = `bank_tran_id`; also store card type/brand, risk level, gateway amount/currency/status. Confirm against the SSLCommerz integration in Phase 5. |
| **Blocking status** | **Not blocking Phase 1.** Blocks Phase 5 only. |

#### Q-44 — Declared value, liability and cap

| | |
|---|---|
| **Impact if unanswered** | `declaredValuePoisha` is optional in the proposed schema, so booking can be built without an answer. What is undefined is whether it is ever required, whether it changes the fee, and whether a cap exists. |
| **Choices** | (a) optional, liability reference only, no pricing effect, cap agreed later; (b) required at booking; (c) affects pricing (would change the fee engine). |
| **Recommended default** | (a) — optional `declaredValuePoisha` (≥ 0), liability reference only, never affects `deliveryFeePoisha`/`totalDuePoisha`; claims workflow stays out of scope (Q-40). |
| **Blocking status** | **Not blocking Phase 1.** Blocks Phase 3 (booking form) only. |

### 10.2 Questions listed as blocking Phase 1

#### Q-14 — Email verification policy

| | |
|---|---|
| **Impact if unanswered** | Better Auth's `emailVerification` behaviour, the signup flow and the password-reset story are configured in Phase 1. Wrong assumption ⇒ rework of the signup/reset flows and possible deliverability cost. |
| **Choices** | (a) verification optional for customers, required for staff; (b) required for everyone; (c) disabled for everyone. |
| **Recommended default** | (a) — reset still works for unverified customers (delivery channel must be confirmed, see Q-20); staff must verify. Revisit if abuse appears. |
| **Blocking status** | **Blocking** — must be explicitly accepted before the Phase 1 auth configuration is coded. |

#### Q-16 — Operator credential provisioning

| | |
|---|---|
| **Impact if unanswered** | Determines how Admin creates operators in Phase 1 (invite link vs temporary password vs in-person) and how much of Q-20 (email provider) is on the critical path. |
| **Choices** | (a) one-time invite/reset link emailed to the operator, forced password change; (b) temporary password delivered out-of-band by Admin; (c) in-person handover. |
| **Recommended default** | (a) with (b) as documented fallback when email is unavailable. |
| **Blocking status** | **Blocking** — the operator provisioning flow is a Phase 1 deliverable. |

#### Q-17 — Branch deactivation and assigned operators

| | |
|---|---|
| **Impact if unanswered** | Phase 1 builds the branch `status` field and the `branchId`-scoped operator guard. Without a rule, "what does `INACTIVE` mean for a logged-in operator?" is ambiguous — the security-relevant half of the question. The in-flight-parcel half only matters from Phase 4. |
| **Choices** | (a) deactivation blocks new bookings/assignments; operators may log in but cannot act for that branch; Admin reassigns; no auto-cancel; (b) operators of an inactive branch cannot log in at all; (c) auto-reassign/auto-cancel. |
| **Recommended default** | (a). |
| **Blocking status** | **Partially blocking** — the access-control half must be accepted before Phase 1 guards are written; the parcel-reassignment half belongs to Phase 4 (see §10.3). |

#### Q-21 — Profile image storage

| | |
|---|---|
| **Impact if unanswered** | Phase 1 does not need image *upload*: Better Auth's `image` field can hold the Google-provided URL only. Only an upload feature (Phase 7) needs a provider decision. |
| **Choices** | (a) no upload in Phase 1/7 scope until a provider is chosen; (b) Cloudinary signed uploads; (c) S3 signed uploads. |
| **Recommended default** | (a) for Phase 1 — store a URL only, no file uploads; decide the provider before Phase 7 (Cloudinary or S3, signed/controlled uploads, JPEG/PNG/WebP, ≤ 2 MB, re-encoded, no SVG). |
| **Blocking status** | **Not genuinely blocking Phase 1** if the "no upload yet" scope is stated explicitly; otherwise listed as blocking. Recommend an explicit deferral decision (see §10.3). |

#### Q-27 — Application-level PII encryption

| | |
|---|---|
| **Impact if unanswered** | No Phase 1 code depends on it: schema, search and masking are all compatible with Atlas encryption at rest plus API masking. If field-level encryption were later required, search/reporting would be redesigned — which is why it must be consciously deferred, not ignored. |
| **Choices** | (a) Atlas encryption at rest + least privilege + API masking; (b) application-level field encryption for phone/address. |
| **Recommended default** | (a). |
| **Blocking status** | **Not blocking Phase 1 code.** Needs an explicit acceptance of the default; recommend keeping it tracked as Phase 8 hardening (see §10.3). |

#### Q-29 — Database hardening for immutable history

| | |
|---|---|
| **Impact if unanswered** | `tracking_histories` is not created until Phase 3, and Phase 1 already commits to application-level immutability (no update/delete routes, model guards, transactions). A DB-level append-only role is an operational hardening step, not a Phase 1 prerequisite. |
| **Choices** | (a) application-level immutability now, restricted DB role later; (b) DB-level append-only role from the start. |
| **Recommended default** | (a). |
| **Blocking status** | **Not blocking Phase 1 code.** Accept the default now; track the restricted role as Phase 8 (see §10.3). |

#### Q-31 — Email change, phone verification and uniqueness

| | |
|---|---|
| **Impact if unanswered** | The `users` schema and the Phase 1 profile-update endpoint need to know: can email change, is phone unique/verified? Wrong guess ⇒ index and endpoint rework. |
| **Choices** | (a) no email change in Phase 1; phone optional, validated, not unique, not verified; (b) email change with re-verification; (c) phone unique and/or verified. |
| **Recommended default** | (a). |
| **Blocking status** | **Blocking** (schema/profile contract) — but cheap to accept: the default requires no extra infrastructure. |

#### Q-42 — `employeeId` (Phase 1 listing)

Covered in §10.1 — the Phase 1 schema/index decision proceeds on the default; the staff-required rule waits for the HR format (Phase 6).

### 10.3 Reconciliation of the Phase 1 blocking list

| Question | Listed in §9 as | Individual entry says | Recommended reconciled position |
|---|---|---|---|
| Q-14 | Phase 1 | Phase 1 | Keep — blocking. |
| Q-16 | Phase 1 | Phase 1/6 | Keep — blocking (operator provisioning is Phase 1). |
| Q-17 | Phase 1 | Phase 4/6 | **Split:** access-control meaning of branch `status` blocks Phase 1; in-flight parcel reassignment is Phase 4. |
| Q-21 | Phase 1 | Phase 1/7 | **Conditional:** blocking only if profile-image upload is in Phase 1 scope; otherwise explicitly defer to Phase 7 ("URL only" in Phase 1). |
| Q-27 | Phase 1 | Phase 8 | **Reclassify to Phase 8** after the default (a) is accepted; no Phase 1 code depends on it. |
| Q-29 | Phase 1 | Phase 8 | **Reclassify to Phase 8** after the default (a) is accepted; `tracking_histories` starts in Phase 3. |
| Q-31 | Phase 1 | Phase 1/7 | Keep — blocking for the schema/profile contract. |
| Q-42 | Phase 1 | Phase 1/6 | Keep — schema/index decision needed in Phase 1; staff-required rule at Phase 6. |

**Decisions needed from the client before Phase 1 coding starts (minimum):**

1. Q-14 default (a) — email verification policy.
2. Q-16 default (a) — operator invite link + forced change.
3. Q-17 default (a) — meaning of branch deactivation (access-control half).
4. Q-31 default (a) — no email change; phone optional/not unique/not verified.
5. Q-42 default (a) — `employeeId` optional, unique sparse.
6. Explicit deferral or acceptance for Q-21, Q-27, Q-29 (per the table above).

Everything else in this review can proceed on the proposed defaults without blocking Phase 1.

---

## 11. Stage 7 model decisions and documented stops (2026-12-07)

Stage 7 implemented the parcel domain models (`parcels`, `tracking_histories`, `payments`, `payment_events`, `pricing_rules`) with indexes, validation and tests. This section records the technical choices made inside that work and the points where implementation **stopped** because a business decision is still open. Full implementation detail: [database-design.md §11.4](./database-design.md#114-parcel-domain-models--implementation-status-2026-12-07-stage-7).

### 11.1 Technical decisions taken (no business rule invented)

| # | Decision | Rationale |
|---|---|---|
| T1 | Nullable unique fields (`payments.transactionId`, `payments.idempotencyKey`, `payments.gateway.validationId`) use **partial unique indexes with `$type: 'string'`** instead of the documented "unique sparse". | Sparse indexes still index explicit `null`s; every payment stores `transactionId: null` by default, so a second COD payment would collide. Same intent, safe with nullable fields. |
| T2 | `billableWeightKg` and `totalDuePoisha` are **recomputed on every validation** from the documented formulas; invalid cross-field combinations are **rejected** via `invalidate()`, never silently repaired. | The formulas and rules are documented in database-design §5.3; silent repair would mask buggy callers. |
| T3 | `payment_events` append-only **except one guarded update** limited to `processingStatus`/`result`/`error`/`processedAt`; deletes always rejected. | database-design §5.6 explicitly asks to "document the choice" — this is that choice. Replays are absorbed by the unique `providerEventId` index instead of row edits. |
| T4 | Tracking-history append-only is enforced by Mongoose middleware on every update/delete op (query and document context), verified to throw **without a DB connection**. | §5.4 requirement; DB-level hardening stays Q-29 (client decision). Caveat documented: `bulkWrite` bypasses middleware, so services must never bulk-write history. |
| T5 | Phone setter normalises to `+8801XXXXXXXXX`; invalid input is left trimmed so the path `match` produces a clear validation error instead of a setter crash. | database-design §8.3 normalisation rule. |
| T6 | The §5.3 `currentBranchId` semantics table is enforced at schema level (CANCELLED left unconstrained, exactly as documented). | The table is explicit in the docs; the state machine still owns all *transitions*. |

### 11.2 Stopped — decisions required before these can be completed

| Item | Question | What was built instead |
|---|---|---|
| Parcel `category` enum | **Q-41** | Free-text `category` (max 50 chars, nullable, no pricing effect). No enum invented. |
| `declaredValuePoisha` cap | **Q-44** | Integer ≥ 0 only; no cap enforced. |
| `pricingRules.maxWeightGrams` value | **Q-04** | Field required (integer ≥ 1); no value chosen and **no seed document created**. |
| Pricing seed rates / Dhaka definition | **Q-01/Q-02/Q-04** | No `pricing_rules` documents written at all — seeding is an explicit data change requiring approval (§11.1 seed list). |
| Tracking ID exact format | **Q-25** | Uppercase alphanumeric groups with hyphens, 6–64 chars; generation logic deferred to the booking API (Phase 2). |
| Which SSLCommerz identifier fills `transactionId` | **Q-43** (String type already settled) | Field is String + unique-partial; presence enforced for PREPAID payments, mapping left open. |
| State-machine transition rules / admin cancellation set | **§6 state machine, Q-11** | Schema enforces only the documented cross-field rules; transitions will use status-predicate conditional updates in Phase 2/3. |
| Weight vs active rule; fee snapshot equals rule calculation; `DELIVERED ⇒ COD paid` | Booking/delivery-time checks | Not schema-enforceable without a DB read — the booking and delivery services must enforce them. |
| `audit_logs` model | database-design §5.8 (recommended, not launch-blocking) | Not created — out of Stage 7 scope. |

**Verification note:** 72/72 tests pass (`api/tests/parcel-models.test.ts` adds 39 DB-free tests covering valid/invalid documents, duplicate-ID index declarations, invalid weights/money, missing references, append-only enforcement and payment/pricing uniqueness). No database connection is opened by the test suite, and no index or document was written to any environment in this stage.

---

## 12. Stage 8 pricing engine decisions and documented stops (2026-12-07)

Stage 8 implemented the delivery-fee calculator: `POST /api/v1/public/fee-quotes`, the pricing service, and 40 new tests (112/112 total). Endpoint contract: [api-design.md §5.1](./api-design.md#51-fee-quote). Formula: [business-workflows.md §5.4](./business-workflows.md#54-fee-calculation).

### 12.1 Technical decisions taken (no business rule invented)

| # | Decision | Rationale |
|---|---|---|
| T1 | The Branch model gained the **documented** `status: ACTIVE \| INACTIVE` field (database-design §5.2, default `ACTIVE`). | Required to reject inactive branches (task + §5.2 "only ACTIVE branches are selectable"). Already anticipated by the auth middleware's defensive `branch.status` check and existing test mocks. The default means pre-existing documents read as `ACTIVE` on hydration — **no data migration needed, no query filters changed**, so `GET /public/branches` and Stage 6 dashboards behave identically. |
| T2 | The §5.4 formula's hardcoded free allowance `1` is generalised to the rule field `freeWeightKg`. | The field exists for exactly this purpose; identical output for the documented seed value (1). Keeps the calculator rule-driven instead of hardcoded. |
| T3 | District comparison is case/whitespace-insensitive; "Dhaka" is read from the rule's `dhakaDistrict`. | Presentation casing must never change a price; no hardcoded Dhaka literal (Q-01/Q-02 stay open). |
| T4 | The service exposes a `PricingDeps` repository seam (branch lookup + active-rule lookup); the controller uses the MongoDB defaults. | Keeps all pricing tests DB-free (no local mongod; no DB writes) while production code paths are unchanged. |
| T5 | Check order: weight sanity → active rule (`503`) → branches (`400`) → fee calc incl. weight-vs-max (`400`). | Mirrors the documented booking sequence (§5.2 steps 2–3); malformed input is rejected before any I/O. |
| T6 | The Zod schema is `.strict()`. | api-design §5.1: "Do not accept a client-supplied price" — unknown keys (e.g. `deliveryFeePoisha`) are rejected outright. |
| T7 | The quote response adds `pricingRuleId` next to the documented `pricingRuleVersion`. | The stage requires recording which rule/version produced the charge; a strict superset of the documented contract. |

### 12.2 Stopped — decisions required before these can be completed

| Item | Question | What was built instead |
|---|---|---|
| **Seeding the pricing rule** (৳60 / ৳120 / ৳20, free 1 kg) | **Q-01 / Q-02 / Q-04** | **No `pricing_rules` document was written.** The rates live only in the (unseeded) rule fields, so the endpoint correctly returns `503 CONFIGURATION_ERROR` until a rule is created. Seeding is an explicit data change awaiting client approval — notably `maxWeightGrams` (Q-04, proposed `30000`). |
| District taxonomy / formal Dhaka definition | **Q-01 / Q-02** | `dhakaDistrict` is read from the rule (default `"Dhaka"`); no district list or division enum invented. |
| Branch `division`, `location`, `email`, `deactivatedAt` fields and the documented `{status, division, district}` index | database-design §5.2 | Not added — outside Stage 8 scope (documented gap). No index needed for quoting: branch lookups are by `_id`. |
| Filtering `GET /api/v1/public/branches` to `ACTIVE` only | api-design §3.2 ("Active branches") | **Deliberately not changed.** A server-side `{status: 'ACTIVE'}` query would exclude pre-existing documents that predate the field (MongoDB matches only stored values; the Mongoose default applies at hydration, not in queries) — branches would vanish from the public list until a backfill migration runs. Needs its own approval alongside the field backfill. |
| Booking flow (authoritative recalculation, `409 PRICE_CHANGED`, `pricing` snapshot write) | Phase 2 | Not implemented — Stage 8 is quote-only. The quote already returns `pricingRuleId`/`pricingRuleVersion` for the future snapshot. |
| Frontend booking form / fee widget | Phase 2 | Not built (out of scope). The existing `client/src/lib/api-client.ts` `apiFetch` helper already covers calling the endpoint when the form arrives — no new client helper was needed. |

**Verification note:** `api` lint, type-check and build are green; **112/112 tests pass** (40 new in `api/tests/pricing.test.ts`, DB-free via injected repository fakes). No documents were written to any collection: `parcels`, `tracking_histories`, `payments` and `payment_events` remain absent, and `pricing_rules` exists with the documented §7 index plan but **0 documents** (created by the documented dev `autoIndex` behaviour when the route was registered — `db.ts`, database-design §11.3; production runs with `autoIndex` off).
