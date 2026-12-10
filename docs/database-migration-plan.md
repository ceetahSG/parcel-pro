# Production Database Migration Plan (MongoDB Atlas)

**Date:** 2026-12-10 · **Status:** PLAN ONLY — nothing was migrated, copied, modified or deleted.
**Companion docs:** [database-design.md](./database-design.md) · [vercel-deployment-setup.md](./vercel-deployment-setup.md) (Stage 17C)

**Method:** every fact below was gathered with **read-only** operations (`listCollections`, `countDocuments`, `indexes()`, `findOne`, `distinct`, aggregation reads, Mongoose `validateSync`) against the currently configured development database. No write, no `update*`, no `delete*`, no `drop`, no index change was performed — on any database.

---

## 1. Where the data lives today (verified)

An important discovery from inspection: **the configured development `DATABASE_URL` already points at a MongoDB Atlas replica set** (`ac-****-shard-00-0*.****.mongodb.net`, replica set `atlas-****-shard-0`, TLS, `authSource=admin`). There is no local/self-hosted MongoDB in this repository's configuration.

Therefore "migrate to Atlas" in practice means one of:

| Option | When to use |
|---|---|
| **A (recommended): new, separate production Atlas cluster** (M10+, different project) and copy dev → prod | The current Atlas cluster is your development/test cluster. Production must never share a cluster, credentials or connection string with development. |
| B: promote the current cluster to production | Only if you confirm it was never a shared/personal cluster and you accept rebuilding a *new* development database afterwards. |

The plan below assumes **Option A**. Everything except the connection strings is identical for Option B.

**Hard rules this plan obeys:**

- Production and development use **different Atlas clusters, different DB users, different connection strings**.
- The existing development database is **never** modified, re-pointed or dropped by this migration.
- Customer credentials (password hashes, session tokens, email addresses) are **never** printed in logs, scripts, tickets or this document.

---

## 2. Inventory — collections and documents (verified 2026-12-10)

Database name: `parcel-pro` · **10 collections · 135 documents total.**

| Collection | Docs | Managed by | Purpose |
|---|---:|---|---|
| `branches` | 100 | Mongoose (`Branch`) | Branch master data |
| `tracking_histories` | 13 | Mongoose (`TrackingHistory`) | Parcel event timeline |
| `accounts` | 7 | Better Auth | Credential accounts (`providerId`, `password` hash) |
| `payments` | 5 | Mongoose (`Payment`) | Payment attempts/records |
| `users` | 4 | Better Auth | User accounts + roles |
| `sessions` | 3 | Better Auth | Login sessions (tokens) |
| `parcels` | 2 | Mongoose (`Parcel`) | Shipments |
| `pricing_rules` | 1 | Mongoose (`PricingRule`) | Fee rule v1 (active) |
| `payment_events` | 0 | Mongoose (`PaymentEvent`) | SSLCommerz IPN events (empty) |
| `verifications` | 0 | Better Auth | Email verification tokens (empty) |

Referenced-by graph (for relationship preservation):

```
users._id ──< accounts.userId          users._id ──< sessions.userId
users._id ──< parcels.customerId       users._id ──< tracking_histories.actorUserId
branches._id ──< parcels.{origin,destination,current}BranchId
branches._id ──< tracking_histories.{branchId,fromBranchId,toBranchId}
parcels._id ──< payments.parcelId      parcels._id ──< tracking_histories.parcelId
parcels.pricing.ruleId ──> pricing_rules._id
payments._id ──< payment_events.paymentId
```

---

## 3. Document/schema compatibility (verified)

- **All 121 documents in the six Mongoose-managed collections pass `validateSync()` against the current schemas** — zero invalid documents (checked: `parcels`, `branches`, `tracking_histories`, `payments`, `payment_events`, `pricing_rules`).
- `users`, `sessions`, `accounts`, `verifications` are Better Auth-managed (no Mongoose model); they were checked by field inspection and are structurally consistent with the installed Better Auth version.
- Enum values found are all within the current schemas: `users.role ∈ {ADMIN, CUSTOMER, OPERATOR}`, `users.accountStatus = ACTIVE`, `parcels.status ∈ {OUT_FOR_DELIVERY, DELIVERED}`, `parcels.paymentStatus ∈ {PAID, UNPAID}`, `payments.status ∈ {PAID, FAILED}`, `payments.kind ∈ {COD, PREPAID}`, `branches.status = ACTIVE`.
- Every `branches` document has the current `status` field (no pre-migration leftovers).

### 3.1 Inconsistencies found (fix-or-preserve decisions required **before** migration)

| # | Finding | Severity | Recommended action |
|---|---|---|---|
| I-1 | **Mixed `_id`/FK types.** `users._id` (and `sessions.userId`, most `accounts.userId`) are stored as **strings** (Better Auth `generateId` returns `ObjectId().toString()`), while `parcels.customerId`, `parcels.*BranchId`, `tracking_histories.*` are stored as **ObjectId**. Cross-collection lookups in the app work because it never uses `populate()` and queries each side with its own type. | ⚠️ by design, but fragile | **Preserve exactly as-is.** Do not "normalize" types during migration — a silent type change would break either Better Auth lookups or Mongoose queries. Document the duality in `database-design.md` as a known constraint. |
| I-2 | **3 orphaned `accounts` documents** whose `userId` matches no `users._id` (leftovers of deleted users; one even stores `userId` as ObjectId). | ⚠️ low | **Do not migrate them** (exclude by `_id`), or migrate and delete in prod afterwards with an approved one-liner. Excluding is safer: they are unreachable dead data holding password hashes of deleted users. |
| I-3 | **All 4 `users` have `employeeId: null`**, including the ADMIN and both OPERATORs. The unique index on `employeeId` uses `partialFilterExpression: {employeeId: {$gte: ""}}`, so nulls never conflict — no integrity risk. | ℹ️ cosmetic | Migrate as-is; optionally assign employee IDs later via the admin UI (not part of this migration). |
| I-4 | **3 active `sessions`** exist in dev. Session tokens are bound to `BETTER_AUTH_SECRET`; production uses a **different** secret, so copied sessions will be unusable anyway. | ℹ️ | Migrate or skip — skipping is cleaner. Recommend **excluding `sessions` and `verifications`** from the copy (users simply log in again in production). |
| I-5 | **`pricing_rules` contains exactly one active rule (v1)** — live fee quotes depend on it. | ✅ must migrate | Include; verify presence post-migration (§6). |
| I-6 | Two `parcels` reference the same customer; `customerId` values are ObjectId while the `users` lookup key is string (see I-1). | ℹ️ | Preserve as-is. |

---

## 4. Index inventory (must exist identically after migration — verified)

`mongorestore` recreates every index from the dump; this list is the **verification checklist** (§6.3). Partial and unique indexes are load-bearing: they enforce booking idempotency, one-active-price-rule, unique tracking IDs and payment uniqueness.

| Collection | Index (name) | Keys | Unique | Partial filter |
|---|---|---|---|---|
| `users` | `users_email_uidx` | `email:1` | ✅ | — |
| `users` | `users_employeeId_uidx` | `employeeId:1` | ✅ | `{"employeeId": {"$gte": ""}}` |
| `users` | `branchId_1_accountStatus_1` | `branchId:1, accountStatus:1` | — | — |
| `users` | `role_1_accountStatus_1` | `role:1, accountStatus:1` | — | — |
| `users` | `users_role_idx` / `users_accountStatus_idx` / `users_branchId_idx` / `createdAt_-1` | single-field | — | — |
| `parcels` | `trackingId_1` | `trackingId:1` | ✅ | — |
| `parcels` | `customerId_1_clientRequestId_1` | `customerId:1, clientRequestId:1` | ✅ | — |
| `parcels` | `customerId_1_createdAt_-1`, `originBranchId_1_status_1_createdAt_-1`, `destinationBranchId_1_status_1_createdAt_-1`, `currentBranchId_1_status_1_createdAt_-1`, `status_1_createdAt_-1`, `paymentMethod_1_paymentStatus_1`, `createdAt_-1` | compound | — | — |
| `branches` | `branchCode_1` | `branchCode:1` | ✅ | — |
| `branches` | `district_1_area_1` | `district:1, area:1` | — | — |
| `branches` | `name_text_area_text_addressLine_text` | **text index** | — | — |
| `payments` | `parcelId_1_kind_1` | `parcelId:1, kind:1` | ✅ | `{"status": {"$in": ["PAID","REFUND_PENDING","REFUNDED"]}}` |
| `payments` | `transactionId_1` | `transactionId:1` | ✅ | `{"transactionId": {"$type": "string"}}` |
| `payments` | `gateway.validationId_1` | `gateway.validationId:1` | ✅ | `{"gateway.validationId": {"$type": "string"}}` |
| `payments` | `idempotencyKey_1` | `idempotencyKey:1` | ✅ | `{"idempotencyKey": {"$type": "string"}}` |
| `payments` | `parcelId_1_kind_1_attemptNo_1` | `parcelId:1, kind:1, attemptNo:1` | ✅ | — |
| `payments` | `parcelId_1_createdAt_-1`, `customerId_1_createdAt_-1`, `status_1_createdAt_-1`, `kind_1_status_1_paidAt_-1`, `branchId_1_kind_1_status_1_paidAt_-1` | compound | — | — |
| `sessions` | `sessions_token_uidx` | `token:1` | ✅ | — |
| `sessions` | `sessions_userId_idx` | `userId:1` | — | — |
| `accounts` | `accounts_userId_idx` | `userId:1` | — | — |
| `tracking_histories` | `parcelId_1_occurredAt_1`, `branchId_1_occurredAt_-1`, `actorUserId_1_occurredAt_-1`, `eventType_1_occurredAt_-1` | compound | — | — |
| `pricing_rules` | `version_1` | `version:1` | ✅ | — |
| `pricing_rules` | `active_1` | `active:1` | ✅ | `{"active": true}` |
| `pricing_rules` | `effectiveFrom_-1` | `effectiveFrom:-1` | — | — |
| `payment_events` | `providerEventId_1` | `providerEventId:1` | ✅ | — |
| `payment_events` | `paymentId_1_receivedAt_-1`, `processingStatus_1_receivedAt_1` | compound | — | — |
| `verifications` | `verifications_identifier_idx` | `identifier:1` | — | — |

No TTL indexes exist (session expiry is enforced by Better Auth at read time).

---

## 5. Migration procedure (execute later, with approval — NOT run now)

### 5.1 Preconditions

1. Create the **production Atlas cluster** (separate project, `iad1`-aligned region, M10+ for continuous backups).
2. Create a dedicated prod DB user with a **new** password; allow network access only from Vercel's egress ranges (or the Atlas↔Vercel integration).
3. Generate the production secrets: `BETTER_AUTH_SECRET` (≥ 32 chars, `openssl rand -base64 48`). **Production must use a different secret than development** — this alone invalidates copied sessions (I-4).
4. Fill the Stage 17C env tables ([vercel-deployment-setup.md](./vercel-deployment-setup.md) §6) with the new prod `DATABASE_URL` — never reuse the dev value.

### 5.2 Backup first (source-side, read-only + dump)

```bash
# Backup the CURRENT development database to your local machine (read-only on source)
mongodump --uri="$DEV_DATABASE_URL" --db=parcel-pro \
  --out="./backup/pre-migration-$(date +%Y%m%d-%H%M%S)"
# Optional integrity archive
tar -czf ./backup/pre-migration-$(date +%Y%m%d-%H%M%S).tgz ./backup/pre-migration-*
```

Keep this backup until the production database has been verified for at least one full week. It is your rollback for the source (which this migration never writes to anyway).

### 5.3 Copy dev → production

```bash
# Restore into the PRODUCTION cluster (target only; source stays untouched)
mongorestore --uri="$PROD_DATABASE_URL" \
  --nsFrom='parcel-pro.*' --nsTo='parcel-pro.*' \
  --dir=./backup/pre-migration-*/parcel-pro \
  --numInsertionWorkersPerCollection=4
```

**Exclusions (per §3.1):**

- `sessions` and `verifications`: skip (`--nsExclude` or delete the two directories from the dump before restoring) — tokens are invalid under the new `BETTER_AUTH_SECRET`.
- Orphaned `accounts` (I-2): before restoring, remove them from the dump with a read-only listing to identify them:
  `mongosh "$DEV_DATABASE_URL" --quiet --eval 'db.getSiblingDB("parcel-pro").accounts.find({userId:{$nin:db.getSiblingDB("parcel-pro").users.find({},{_id:1}).toArray().map(u=>u._id)}},{_id:1}).forEach(a=>print(a._id))'`
  then delete the matching `.bson` entries **in the dump copy only** (never on the source), or restore everything and delete the two/three documents in production afterwards.

**Why this preserves everything that matters:**

- `mongodump`/`mongorestore` copy **raw BSON** → `ObjectId` stays `ObjectId`, string stays string, dates stay dates → **all `_id`s and all relationships are preserved byte-for-byte** (I-1 stays consistent).
- `mongorestore` recreates **every index including unique and partial indexes** from §4 automatically.
- No schema migration is needed — all documents already validate (§3).

### 5.4 Order of operations with the apps

1. Migrate DB → 2. verify (§6) → 3. deploy API (Stage 17C order: API first) → 4. deploy web → 5. smoke-test.

---

## 6. Verification procedure (all read-only)

### 6.1 Counts and content

```bash
mongosh "$PROD_DATABASE_URL" --quiet --eval '
const d = db.getSiblingDB("parcel-pro");
["branches","tracking_histories","accounts","payments","users","parcels","pricing_rules","payment_events","verifications"]
  .forEach(c => print(c, d[c].countDocuments()))'
```

Expected (after exclusions): `branches 100`, `tracking_histories 13`, `accounts 4` (7 − 3 orphans), `payments 5`, `users 4`, `parcels 2`, `pricing_rules 1`, `payment_events 0`, `verifications 0`, `sessions 0` (excluded).

- **`_id` set equality** (proves nothing was re-generated): compare `db.<coll>.find({}, {_id:1})` sorted output between source and target — must be identical for every collection.
- **Relationship spot-checks:** for each parcel, `customerId` must resolve to an existing `users._id` **using ObjectId↔string-aware comparison** (I-1), `originBranchId`/`destinationBranchId` must exist in `branches`, each `payments.parcelId` must exist in `parcels`, `parcels[].pricing.ruleId` must exist in `pricing_rules`.
- **Content spot-checks:** one known Tracking ID (taken from the backup listing at migration time, not recorded here since Tracking IDs act as bearer secrets per security-plan §6) returns the same status/timeline in both databases; `pricing_rules` shows `version:1, active:true`.

### 6.2 Index verification (must match §4 exactly)

```bash
mongosh "$PROD_DATABASE_URL" --quiet --eval '
db.getSiblingDB("parcel-pro").getCollectionNames().forEach(c =>
  print(c, JSON.stringify(db.getSiblingDB("parcel-pro")[c].getIndexes().map(i=>({n:i.name,u:!!i.unique,p:i.partialFilterExpression||null})))))'
```

Diff against the §4 table — every name, `unique` flag and `partialFilterExpression` must match. Also run one query per hot path and confirm index usage (`explain("executionStatus")` shows `IXSCAN`, not `COLLSCAN`) for: `parcels` by `trackingId`, by `customerId+createdAt`; `users` by `email`; `payments` by `parcelId+kind`.

### 6.3 Application smoke test (after deploy — manual, Stage 17C preview procedure §10)

- Public tracking of a real Tracking ID → 200 with identical data (read the ID from your own records; Tracking IDs are bearer secrets).
- Register a **new** test user in production (do not attempt to reuse dev credentials — password hashes *can* migrate, but the account list should be treated as dev data until you decide otherwise), log in, book nothing, log out.
- Admin login → branches list (100 rows), reports render.
- Confirm the API log shows no `CastError`/`strictQuery` warnings (would indicate a type mismatch introduced by the copy — the exact risk I-1 warns about).

### 6.4 Security verification

- Prod connection string and `BETTER_AUTH_SECRET` are **different** from dev values (compare only the fact of difference, never print either value).
- No dev-only variables (`INITIAL_ADMIN_*`, `API_PROXY_TARGET`) are set in production.
- `mongosh` history, CI logs and tickets contain no connection strings, password hashes, session tokens or customer email addresses (this document deliberately redacts the Atlas host and all addresses).

---

## 7. Rollback

- **Target:** drop the production database/collection set and re-run §5.3 from a known-good backup — production is disposable until §6 passes.
- **Source:** never at risk — this plan performs no writes against the development database (verified: all inspection queries were reads).
- **App:** redeploy the previous release; the API reads its DB only through `DATABASE_URL`, so no code rollback is needed for DB-only issues.

---

## 8. Explicitly out of scope / not executed

- ❌ No migration was executed; no backup was even taken (the plan stops at procedure).
- ❌ No Atlas cluster, DB user or network rule was created.
- ❌ No document, index or collection was written, altered or deleted on the development database.
- ❌ No customer credentials appear in this document (emails redacted, host redacted, no hashes/tokens shown).
- ⏳ Awaiting your approval: Option A vs B (§1), the `sessions`/`verifications` exclusion (I-4), and the orphaned-`accounts` handling (I-2).
