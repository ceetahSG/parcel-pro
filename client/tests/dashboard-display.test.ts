/**
 * Unit tests for the customer dashboard wire contract (Stage 18).
 *
 * Runs on Node's built-in test runner (`npm test` → `node --test
 * tests/*.test.ts`). The server side of the dashboard (status grouping,
 * recency, ownership) is covered by api/tests/parcel.test.ts; these tests
 * lock the client to that contract — especially that a malformed response
 * is rejected instead of rendering fabricated numbers.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseDashboardData } from "../src/lib/dashboard-display.ts";

const validRecentItem = () => ({
  id: "675f000000000000000000a1",
  trackingId: "PP-AAA111BBB22",
  status: "IN_TRANSIT",
  paymentMethod: "COD",
  paymentStatus: "UNPAID",
  deliveryFeePoisha: 12000,
  totalDuePoisha: 12000,
  receiverName: "Karim Uddin",
  originBranchId: "675f000000000000000000b1",
  destinationBranchId: "675f000000000000000000b2",
  createdAt: "2026-12-01T06:30:00.000Z",
  statusUpdatedAt: "2026-12-02T04:00:00.000Z",
});

const validPayload = () => ({
  summary: { total: 4, pending: 1, inTransit: 2, delivered: 1 },
  recent: [validRecentItem()],
});

describe("dashboard payload validation", () => {
  test("accepts a well-formed payload and keeps the server's counts untouched", () => {
    const parsed = parseDashboardData(validPayload());
    assert.deepEqual(parsed.summary, {
      total: 4,
      pending: 1,
      inTransit: 2,
      delivered: 1,
    });
    assert.equal(parsed.recent.length, 1);
    assert.equal(parsed.recent[0].trackingId, "PP-AAA111BBB22");
  });

  test("accepts an empty customer (zero counts, no recent rows)", () => {
    const parsed = parseDashboardData({
      summary: { total: 0, pending: 0, inTransit: 0, delivered: 0 },
      recent: [],
    });
    assert.deepEqual(parsed.summary, {
      total: 0,
      pending: 0,
      inTransit: 0,
      delivered: 0,
    });
    assert.deepEqual(parsed.recent, []);
  });

  test("rejects payloads that are not objects", () => {
    for (const bad of [null, undefined, "ok", 42, []]) {
      assert.throws(() => parseDashboardData(bad));
    }
  });

  test("rejects missing or malformed summary counts", () => {
    const variants = [
      {},
      { summary: null },
      { summary: { total: 4, pending: 1, inTransit: 2 } }, // missing delivered
      { summary: { total: 4, pending: -1, inTransit: 2, delivered: 1 } },
      { summary: { total: 4.5, pending: 1, inTransit: 2, delivered: 1 } },
      { summary: { total: "4", pending: 1, inTransit: 2, delivered: 1 } },
    ];
    for (const variant of variants) {
      assert.throws(
        () => parseDashboardData({ ...variant, recent: [] }),
        `expected rejection for ${JSON.stringify(variant)}`,
      );
    }
  });

  test("rejects a missing or malformed recent list", () => {
    const base = { summary: { total: 0, pending: 0, inTransit: 0, delivered: 0 } };
    for (const recent of [undefined, null, "rows", {}]) {
      assert.throws(() => parseDashboardData({ ...base, recent }));
    }
  });

  test("rejects recent rows missing the fields the UI renders", () => {
    const summary = { total: 1, pending: 1, inTransit: 0, delivered: 0 };
    const incomplete = [
      { ...validRecentItem(), trackingId: undefined },
      { ...validRecentItem(), status: undefined },
      { ...validRecentItem(), createdAt: 1764561000000 },
      { ...validRecentItem(), id: 7 },
    ];
    for (const recent of incomplete) {
      assert.throws(() => parseDashboardData({ summary, recent: [recent] }));
    }
  });
});
