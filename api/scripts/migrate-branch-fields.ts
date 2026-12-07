/**
 * Migration: legacy branch field names → current schema.
 *
 * Two things are handled, both scoped to the `branches` collection:
 *
 *   1. Field renames: `Name` → `name`, `address` → `addressLine`.
 *      Documents created before the schema correction still carry the
 *      legacy keys, which the current Mongoose schema no longer reads.
 *   2. Stale unique indexes: the DB still has unique indexes on
 *      `Name`, `address`, `district`, `area` and `phone`. The approved
 *      design makes `branchCode` the only business-unique field, so these
 *      are dropped (dropping an index never deletes data).
 *
 * Safety properties:
 *
 *   - Dry-run by default. No writes happen unless `--apply` is passed.
 *   - Idempotent: re-running reports "already migrated" and changes nothing.
 *   - No data loss: the legacy key is only removed in the same atomic
 *     update that writes the new key, and only when the new key is absent
 *     and the legacy value is a non-empty string.
 *   - Conflicts (both keys present) are reported and never overwritten.
 *   - `--apply` exports a full JSON backup of the collection to
 *     `backups/` before writing anything.
 *   - `--rollback <file>` restores documents exactly from that backup.
 *
 * Usage:
 *   npx tsx scripts/migrate-branch-fields.ts                  # dry-run
 *   npx tsx scripts/migrate-branch-fields.ts --apply          # write + backup
 *   npx tsx scripts/migrate-branch-fields.ts --rollback backups/branches-<ts>.json
 *   npx tsx scripts/migrate-branch-fields.ts --apply --allow-production
 *
 * Production guard: `--apply`/`--rollback` refuse to run when
 * NODE_ENV=production unless `--allow-production` is also passed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import env from '../src/config/env.js';

const FIELD_MAP = [
  { legacy: 'Name', current: 'name' },
  { legacy: 'address', current: 'addressLine' },
] as const;

/** Unique indexes allowed to exist on `branches` after migration. */
const ALLOWED_UNIQUE_INDEXES = new Set(['_id_', 'branchCode_1']);

interface BranchDoc {
  _id: mongoose.Types.ObjectId;
  [key: string]: unknown;
}

type FieldState = 'pending' | 'migrated' | 'conflict' | 'invalid-legacy';

interface DocPlan {
  _id: mongoose.Types.ObjectId;
  branchCode: string;
  renames: { legacy: string; current: string; state: FieldState; value?: string }[];
}

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const backupDir = path.resolve(scriptDir, '..', 'backups');

/** Unique indexes the approved design does not allow (name + key for reporting). */
interface StaleIndexInfo {
  name: string;
  key: unknown;
}

const collectStaleUnique = (
  indexes: readonly { name?: string; unique?: boolean; key?: unknown }[],
): StaleIndexInfo[] => {
  const stale: StaleIndexInfo[] = [];
  for (const index of indexes) {
    if (
      index.unique === true &&
      typeof index.name === 'string' &&
      !ALLOWED_UNIQUE_INDEXES.has(index.name)
    ) {
      stale.push({ name: index.name, key: index.key });
    }
  }
  return stale;
};

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

const analyseDoc = (doc: BranchDoc): DocPlan => {
  const renames = FIELD_MAP.map(({ legacy, current }) => {
    const hasLegacy = legacy in doc && doc[legacy] !== null && doc[legacy] !== undefined;
    const hasCurrent = current in doc && doc[current] !== null && doc[current] !== undefined;

    if (!hasLegacy && hasCurrent) {
      return { legacy, current, state: 'migrated' as const };
    }
    if (hasLegacy && hasCurrent) {
      return { legacy, current, state: 'conflict' as const };
    }
    if (hasLegacy && !hasCurrent) {
      return isNonEmptyString(doc[legacy])
        ? { legacy, current, state: 'pending' as const, value: doc[legacy] as string }
        : { legacy, current, state: 'invalid-legacy' as const };
    }
    // Neither key present: nothing to do, report as migrated/absent.
    return { legacy, current, state: 'migrated' as const };
  });

  return {
    _id: doc._id,
    branchCode: typeof doc.branchCode === 'string' ? doc.branchCode : '—',
    renames,
  };
};

const describeState = (state: FieldState): string => {
  switch (state) {
    case 'pending':
      return 'PENDING rename';
    case 'migrated':
      return 'already current';
    case 'conflict':
      return 'CONFLICT (both keys present — will not be touched)';
    case 'invalid-legacy':
      return 'INVALID legacy value (not a non-empty string — skipped)';
  }
};

const parseArgs = (argv: string[]): { apply: boolean; allowProduction: boolean; rollback?: string } => {
  const apply = argv.includes('--apply');
  const allowProduction = argv.includes('--allow-production');
  const rollbackIndex = argv.indexOf('--rollback');
  const rollback = rollbackIndex >= 0 ? argv[rollbackIndex + 1] : undefined;

  if (rollbackIndex >= 0 && !rollback) {
    console.error('Missing path after --rollback.');
    process.exit(1);
  }
  if (apply && rollback) {
    console.error('Use either --apply or --rollback, not both.');
    process.exit(1);
  }
  return { apply, allowProduction, rollback };
};

const connect = async (): Promise<void> => {
  await mongoose.connect(env.DATABASE_URL, { dbName: env.DATABASE_NAME });
};

const dryRun = async (): Promise<number> => {
  const collection = mongoose.connection.collection('branches');
  const docs = (await collection.find({}).toArray()) as unknown as BranchDoc[];

  console.log('DRY RUN — no changes will be written.');
  console.log(`Documents in branches: ${docs.length}`);
  console.log('');

  const plans = docs.map(analyseDoc);
  let pending = 0;
  let conflicts = 0;
  let invalid = 0;
  let migrated = 0;

  for (const plan of plans) {
    const parts = plan.renames.map((r) => `${r.legacy}→${r.current}: ${describeState(r.state)}`);
    console.log(`  branchCode=${plan.branchCode} _id=${String(plan._id)} | ${parts.join(' | ')}`);
    for (const r of plan.renames) {
      if (r.state === 'pending') pending += 1;
      else if (r.state === 'conflict') conflicts += 1;
      else if (r.state === 'invalid-legacy') invalid += 1;
      else migrated += 1;
    }
  }
  console.log('');

  const indexes = await collection.indexes();
  const staleUnique = collectStaleUnique(indexes);
  console.log('Stale unique indexes that --apply would drop:');
  if (staleUnique.length === 0) {
    console.log('  (none)');
  }
  for (const index of staleUnique) {
    console.log(`  ${index.name}: ${JSON.stringify(index.key)}`);
  }
  console.log('');

  console.log(
    `Summary: ${pending} rename(s) pending, ${migrated} field(s) already current, ` +
      `${conflicts} conflict(s), ${invalid} invalid legacy value(s), ` +
      `${staleUnique.length} stale unique index(es).`,
  );
  if (pending > 0 || staleUnique.length > 0) {
    console.log('Run with --apply to perform the migration (a backup is written first).');
  } else {
    console.log('Nothing to do.');
  }
  return 0;
};

const apply = async (allowProduction: boolean): Promise<number> => {
  if (env.NODE_ENV === 'production' && !allowProduction) {
    console.error(
      'Refusing to write in production without --allow-production. ' +
        'Take a backup and re-run with the explicit flag.',
    );
    return 1;
  }

  const collection = mongoose.connection.collection('branches');
  const docs = (await collection.find({}).toArray()) as unknown as BranchDoc[];
  const plans = docs.map(analyseDoc);

  const needsWrite = plans.some((p) => p.renames.some((r) => r.state === 'pending'));
  const indexes = await collection.indexes();
  const staleUnique = collectStaleUnique(indexes);

  if (!needsWrite && staleUnique.length === 0) {
    console.log('Nothing to do — collection is already migrated.');
    return 0;
  }

  // 1. Backup before any write.
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `branches-${stamp}.json`);
  fs.writeFileSync(
    backupPath,
    JSON.stringify(
      {
        collection: 'branches',
        migratedAt: new Date().toISOString(),
        fieldMap: FIELD_MAP,
        docs,
      },
      null,
      2,
    ),
  );
  console.log(`Backup written: ${backupPath}`);

  // 2. Field renames (per document: $set new key and $unset legacy key
  //    in one atomic update; only when the new key is absent).
  let renamed = 0;
  let skippedConflict = 0;
  let skippedInvalid = 0;

  for (const doc of docs) {
    const plan = analyseDoc(doc);
    const pendingRenames = plan.renames.filter((r) => r.state === 'pending');
    if (pendingRenames.length === 0) {
      skippedConflict += plan.renames.filter((r) => r.state === 'conflict').length;
      skippedInvalid += plan.renames.filter((r) => r.state === 'invalid-legacy').length;
      continue;
    }

    const update: Record<string, Record<string, unknown>> = { $set: {}, $unset: {} };
    for (const rename of pendingRenames) {
      (update.$set as Record<string, unknown>)[rename.current] = rename.value;
      (update.$unset as Record<string, unknown>)[rename.legacy] = '';
    }

    const result = await collection.updateOne({ _id: doc._id }, update);
    if (result.modifiedCount === 1) {
      renamed += 1;
    }
    skippedConflict += plan.renames.filter((r) => r.state === 'conflict').length;
    skippedInvalid += plan.renames.filter((r) => r.state === 'invalid-legacy').length;
  }
  console.log(`Documents renamed: ${renamed}`);
  if (skippedConflict > 0) console.log(`Conflict fields left untouched: ${skippedConflict}`);
  if (skippedInvalid > 0) console.log(`Invalid legacy values skipped: ${skippedInvalid}`);

  // 3. Drop stale unique indexes (data is never touched by index drops).
  for (const index of staleUnique) {
    await collection.dropIndex(index.name);
    console.log(`Dropped stale unique index: ${index.name}`);
  }
  // 4. Verify.
  const after = (await collection.find({}).toArray()) as unknown as BranchDoc[];
  const remaining = after.filter((d) => FIELD_MAP.some(({ legacy }) => legacy in d));
  console.log('');
  console.log(
    remaining.length === 0
      ? 'Verification OK: no legacy keys remain.'
      : `WARNING: ${remaining.length} document(s) still carry legacy keys — inspect them manually.`,
  );
  console.log(`Backup for rollback: ${backupPath}`);
  return remaining.length === 0 ? 0 : 1;
};

const rollback = async (backupFile: string, allowProduction: boolean): Promise<number> => {
  if (env.NODE_ENV === 'production' && !allowProduction) {
    console.error('Refusing to write in production without --allow-production.');
    return 1;
  }
  if (!fs.existsSync(backupFile)) {
    console.error(`Backup file not found: ${backupFile}`);
    return 1;
  }

  interface Backup {
    collection?: string;
    docs?: BranchDoc[];
  }
  const parsed = JSON.parse(fs.readFileSync(backupFile, 'utf8')) as Backup;
  if (!Array.isArray(parsed.docs)) {
    console.error('Backup file has no `docs` array — refusing to restore.');
    return 1;
  }

  const collection = mongoose.connection.collection('branches');
  let restored = 0;
  for (const doc of parsed.docs) {
    const { _id, ...rest } = doc;
    if (!_id) continue;
    await collection.replaceOne({ _id }, rest, { upsert: true });
    restored += 1;
  }
  console.log(`Restored ${restored} document(s) from ${backupFile}`);
  console.log('Note: dropped indexes are not restored (they were stale by design).');
  return 0;
};

const main = async (): Promise<number> => {
  const args = parseArgs(process.argv.slice(2));
  await connect();
  try {
    if (args.rollback) {
      return await rollback(args.rollback, args.allowProduction);
    }
    if (args.apply) {
      return await apply(args.allowProduction);
    }
    return await dryRun();
  } finally {
    await mongoose.disconnect();
  }
};

const isDirectRun =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  void main()
    .then((code) => process.exit(code))
    .catch((error: unknown) => {
      console.error('Migration failed:', error instanceof Error ? error.message : error);
      process.exit(1);
    });
}
