/**
 * READ-ONLY inspection of the branches collection.
 *
 * Reports which documents still carry the legacy field names (`Name`,
 * `address`) versus the current schema (`name`, `addressLine`), plus the
 * indexes that currently exist. It performs no writes of any kind.
 *
 * Usage: npx tsx scripts/inspect-branches.ts
 */
import mongoose from "mongoose";
import env from "../src/config/env.js";

interface LegacyDoc {
  _id: mongoose.Types.ObjectId;
  branchCode?: unknown;
  Name?: unknown;
  name?: unknown;
  address?: unknown;
  addressLine?: unknown;
  [key: string]: unknown;
}

const run = async (): Promise<void> => {
  await mongoose.connect(env.DATABASE_URL, { dbName: env.DATABASE_NAME });

  try {
    const collection = mongoose.connection.collection("branches");
    const docs = (await collection
      .find({})
      .toArray()) as unknown as LegacyDoc[];

    console.log(`Total documents: ${docs.length}`);
    console.log("");

    const fieldFrequency = new Map<string, number>();
    for (const doc of docs) {
      for (const key of Object.keys(doc)) {
        fieldFrequency.set(key, (fieldFrequency.get(key) ?? 0) + 1);
      }
    }

    console.log("Field frequency across all documents:");
    for (const [key, count] of [...fieldFrequency.entries()].sort()) {
      console.log(`  ${key}: ${count}`);
    }
    console.log("");

    const legacyName = docs.filter((d) => "Name" in d);
    const legacyAddress = docs.filter((d) => "address" in d);
    const hasName = docs.filter((d) => "name" in d);
    const hasAddressLine = docs.filter((d) => "addressLine" in d);

    console.log(`Documents with legacy 'Name':        ${legacyName.length}`);
    console.log(`Documents with legacy 'address':     ${legacyAddress.length}`);
    console.log(`Documents with current 'name':       ${hasName.length}`);
    console.log(
      `Documents with current 'addressLine':${hasAddressLine.length}`,
    );
    console.log("");

    console.log("Per-document detail:");
    for (const doc of docs) {
      const flags: string[] = [];
      if ("Name" in doc) flags.push("LEGACY Name");
      if ("address" in doc) flags.push("LEGACY address");
      if ("name" in doc) flags.push("current name");
      if ("addressLine" in doc) flags.push("current addressLine");
      console.log(
        `  _id=${String(doc._id)} branchCode=${String(doc.branchCode ?? "—")} [${flags.join(", ")}]`,
      );
    }
    console.log("");

    const indexes = await collection.indexes();
    console.log("Existing indexes:");
    for (const index of indexes) {
      console.log(
        `  ${index.name}: ${JSON.stringify(index.key)}${index.unique ? " (unique)" : ""}`,
      );
    }
  } finally {
    await mongoose.disconnect();
  }
};

void run().catch((error: unknown) => {
  console.error(
    "Inspection failed:",
    error instanceof Error ? error.message : error,
  );
  process.exit(1);
});
