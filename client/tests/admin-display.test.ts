/**
 * Unit tests for the admin console display helpers (Stage 14).
 *
 * Runs on Node's built-in test runner (`npm test` → `node --test
 * tests/*.test.ts`). The server side of every admin flow is covered by
 * api/tests/admin.test.ts; these tests lock the client to the verified API
 * contracts (docs/api-design.md §3.5, §5.11–§5.15) — especially that a
 * hand-edited URL can never emit an invalid filter, sort key, ObjectId or
 * date range to the API.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  ADMIN_ACCOUNT_STATUS_VALUES,
  ADMIN_BRANCH_STATUS_VALUES,
  ADMIN_LIST_PAGE_SIZE,
  ADMIN_MONEY_CARDS,
  ADMIN_PARCEL_PAYMENT_STATUS_VALUES,
  ADMIN_PAYMENT_KIND_VALUES,
  ADMIN_PAYMENT_METHOD_VALUES,
  ADMIN_PAYMENT_STATUS_VALUES,
  ADMIN_ROLE_VALUES,
  ADMIN_STAT_CARDS,
  accountStatusLabel,
  branchStatusLabel,
  buildAdminBranchesHref,
  buildAdminBranchesQuery,
  buildAdminParcelsHref,
  buildAdminParcelsQuery,
  buildAdminPaymentsHref,
  buildAdminPaymentsQuery,
  buildAdminUsersHref,
  buildAdminUsersQuery,
  isCalendarDate,
  pageSummary,
  parseAdminBranchesParams,
  parseAdminParcelsParams,
  parseAdminPaymentsParams,
  parseAdminUsersParams,
  paymentKindLabel,
  paymentMethodName,
  periodLabel,
  validateAdminDateRange,
  formatMoney,
} from "../src/lib/admin-display.ts";
import { paymentStatusLabel } from "../src/lib/parcel-display.ts";

const read = (params: Record<string, string | undefined>) =>
  (name: string) => params[name];

describe("filter option lists", () => {
  test("mirror the documented enums exactly", () => {
    assert.deepEqual([...ADMIN_BRANCH_STATUS_VALUES], ["ACTIVE", "INACTIVE"]);
    assert.deepEqual([...ADMIN_ROLE_VALUES], ["CUSTOMER", "OPERATOR", "ADMIN"]);
    assert.deepEqual([...ADMIN_ACCOUNT_STATUS_VALUES], [
      "ACTIVE",
      "SUSPENDED",
      "DEACTIVATED",
    ]);
    assert.deepEqual([...ADMIN_PAYMENT_KIND_VALUES], ["PREPAID", "COD"]);
    assert.deepEqual([...ADMIN_PAYMENT_METHOD_VALUES], ["SSLCOMMERZ", "CASH"]);
    assert.deepEqual([...ADMIN_PAYMENT_STATUS_VALUES], [
      "INITIATED",
      "PENDING",
      "PAID",
      "FAILED",
      "CANCELLED",
      "REFUND_PENDING",
      "REFUNDED",
    ]);
    assert.deepEqual([...ADMIN_PARCEL_PAYMENT_STATUS_VALUES], [
      "UNPAID",
      "PENDING",
      "PAID",
      "REFUND_PENDING",
      "REFUNDED",
    ]);
  });

  test("labels every enum value and falls back to a humanised word", () => {
    assert.equal(branchStatusLabel("INACTIVE"), "Inactive");
    assert.equal(branchStatusLabel("TELEPORTED"), "Teleported");
    assert.equal(branchStatusLabel(undefined), "Unknown");
    assert.equal(branchStatusLabel(null), "Unknown");
    assert.equal(paymentKindLabel("COD"), "Cash on delivery");
    assert.equal(paymentMethodName("SSLCOMMERZ"), "SSLCOMMERZ gateway");
    assert.equal(paymentMethodName("CASH"), "Cash at counter");
    assert.equal(paymentMethodName("MAGIC_LINK"), "Magic Link");
    assert.equal(accountStatusLabel("DEACTIVATED"), "Deactivated");
    // Parcel/payment labels are shared with the customer/parcel views.
    assert.equal(paymentStatusLabel("PAID"), "Paid");
    assert.equal(paymentStatusLabel("INITIATED"), "Initiated");
  });

  test("dashboard cards only reference real totals keys", () => {
    const knownKeys = new Set([
      "customers",
      "operators",
      "branches",
      "activeBranches",
      "parcels",
      "inTransit",
      "delivered",
      "failedDeliveries",
      "successfulPrepaidPayments",
      "prepaidRevenuePoisha",
      "pendingPrepaid",
      "failedPayments",
      "codCollectedPoisha",
    ]);
    for (const card of [...ADMIN_STAT_CARDS, ...ADMIN_MONEY_CARDS]) {
      assert.ok(knownKeys.has(card.key), `unknown totals key ${card.key}`);
      assert.ok(card.label.length > 0);
      assert.ok(card.hint.length > 0);
    }
    // The four money cards required by §5.11 are all present.
    const moneyKeys = ADMIN_MONEY_CARDS.map((card) => card.key);
    assert.ok(moneyKeys.includes("prepaidRevenuePoisha"));
    assert.ok(moneyKeys.includes("codCollectedPoisha"));
    assert.ok(moneyKeys.includes("pendingPrepaid"));
    assert.ok(moneyKeys.includes("failedPayments"));
  });
});

describe("date range (Asia/Dhaka calendar dates)", () => {
  test("recognises calendar dates only", () => {
    assert.ok(isCalendarDate("2026-12-09"));
    assert.ok(!isCalendarDate("2026-13-45"));
    assert.ok(!isCalendarDate("09/12/2026"));
    assert.ok(!isCalendarDate(""));
  });

  test("accepts unbounded, single-sided and ordered ranges", () => {
    assert.equal(validateAdminDateRange(undefined, undefined), null);
    assert.equal(validateAdminDateRange("2026-12-01", undefined), null);
    assert.equal(validateAdminDateRange(undefined, "2026-12-09"), null);
    assert.equal(validateAdminDateRange("2026-12-01", "2026-12-01"), null);
    assert.equal(validateAdminDateRange("2026-12-01", "2026-12-09"), null);
  });

  test("rejects malformed and reversed ranges with a readable message", () => {
    assert.match(validateAdminDateRange("nope", undefined) ?? "", /YYYY-MM-DD/);
    assert.match(validateAdminDateRange(undefined, "2026-99-99") ?? "", /YYYY-MM-DD/);
    assert.match(
      validateAdminDateRange("2026-12-09", "2026-12-01") ?? "",
      /on or before/,
    );
  });
});

describe("branch list params", () => {
  test("defaults to page 1 with no filters", () => {
    assert.deepEqual(parseAdminBranchesParams(read({})), { page: 1 });
  });

  test("keeps search, status and page from a valid URL", () => {
    assert.deepEqual(
      parseAdminBranchesParams(
        read({ search: "  dhanmondi  ", status: "INACTIVE", page: "3" }),
      ),
      { search: "dhanmondi", status: "INACTIVE", page: 3 },
    );
  });

  test("collapses unknown status and junk page to defaults", () => {
    assert.deepEqual(
      parseAdminBranchesParams(read({ status: "DELETED", page: "-4" })),
      { page: 1 },
    );
    assert.deepEqual(parseAdminBranchesParams(read({ page: "abc" })), { page: 1 });
  });

  test("query always carries the wire limit; href never does", () => {
    const query = buildAdminBranchesQuery({ search: "cgp", status: "ACTIVE", page: 2 });
    const params = new URLSearchParams(query.slice(1));
    assert.equal(params.get("limit"), String(ADMIN_LIST_PAGE_SIZE));
    assert.equal(params.get("page"), "2");
    assert.equal(params.get("search"), "cgp");

    const href = buildAdminBranchesHref("/admin/branches", {
      search: "cgp",
      status: "ACTIVE",
      page: 2,
    });
    assert.equal(href, "/admin/branches?search=cgp&status=ACTIVE&page=2");

    // Defaults stay out of the canonical URL.
    assert.equal(buildAdminBranchesHref("/admin/branches", { page: 1 }), "/admin/branches");
  });
});

describe("parcel list params", () => {
  test("defaults to page 1 with the createdAt:desc sort", () => {
    assert.deepEqual(parseAdminParcelsParams(read({})), {
      sort: "createdAt:desc",
      page: 1,
    });
  });

  test("keeps documented filters and a whitelisted sort", () => {
    const parsed = parseAdminParcelsParams(
      read({
        search: " pp-abc  ",
        status: "IN_TRANSIT",
        paymentStatus: "UNPAID",
        origin: "653f1a2b3c4d5e6f708192a3",
        destination: "653f1a2b3c4d5e6f708192a4",
        customer: "653f1a2b3c4d5e6f708192a5",
        sort: "trackingId:asc",
        page: "4",
      }),
    );
    assert.deepEqual(parsed, {
      search: "pp-abc",
      status: "IN_TRANSIT",
      paymentStatus: "UNPAID",
      originBranchId: "653f1a2b3c4d5e6f708192a3",
      destinationBranchId: "653f1a2b3c4d5e6f708192a4",
      customerId: "653f1a2b3c4d5e6f708192a5",
      sort: "trackingId:asc",
      page: 4,
    });
  });

  test("drops invalid enums, non-ObjectId ids and unknown sorts", () => {
    const parsed = parseAdminParcelsParams(
      read({
        status: "TELEPORTED",
        paymentStatus: "MAYBE",
        origin: "not-an-objectid",
        destination: "653f1a2b3c4d5e6f708192aX",
        customer: "123",
        sort: "password:desc",
        page: "0",
      }),
    );
    assert.deepEqual(parsed, { sort: "createdAt:desc", page: 1 });
  });

  test("build never emits an invalid filter value", () => {
    const query = buildAdminParcelsQuery({
      status: "BOGUS",
      paymentStatus: "BOGUS",
      originBranchId: "nope",
      sort: "raw:column",
      page: 1,
    });
    const params = new URLSearchParams(query.slice(1));
    assert.equal(params.get("status"), null);
    assert.equal(params.get("paymentStatus"), null);
    assert.equal(params.get("originBranchId"), null);
    assert.equal(params.get("sort"), "createdAt:desc");
    assert.equal(params.get("limit"), String(ADMIN_LIST_PAGE_SIZE));
  });

  test("href keeps the URL-side filter names (origin/destination/customer)", () => {
    const href = buildAdminParcelsHref("/admin/parcels", {
      originBranchId: "653f1a2b3c4d5e6f708192a3",
      customerId: "653f1a2b3c4d5e6f708192a5",
      page: 2,
    });
    assert.equal(
      href,
      "/admin/parcels?origin=653f1a2b3c4d5e6f708192a3&customer=653f1a2b3c4d5e6f708192a5&page=2",
    );
    // Round-trip: parsing the href reproduces the same params.
    const url = new URL(href, "http://localhost");
    const parsed = parseAdminParcelsParams((name) =>
      url.searchParams.get(name) ?? undefined,
    );
    assert.equal(parsed.originBranchId, "653f1a2b3c4d5e6f708192a3");
    assert.equal(parsed.customerId, "653f1a2b3c4d5e6f708192a5");
    assert.equal(parsed.page, 2);
  });
});

describe("payment list params", () => {
  test("defaults to an unbounded range on page 1", () => {
    assert.deepEqual(parseAdminPaymentsParams(read({})), { page: 1 });
  });

  test("keeps kind, method, status, branch and a valid date range", () => {
    assert.deepEqual(
      parseAdminPaymentsParams(
        read({
          kind: "COD",
          method: "CASH",
          status: "PAID",
          branchId: "653f1a2b3c4d5e6f708192a3",
          from: "2026-12-01",
          to: "2026-12-09",
          page: "2",
        }),
      ),
      {
        kind: "COD",
        method: "CASH",
        status: "PAID",
        branchId: "653f1a2b3c4d5e6f708192a3",
        from: "2026-12-01",
        to: "2026-12-09",
        page: 2,
      },
    );
  });

  test("an unusable range collapses to all-time instead of erroring", () => {
    // Reversed range: dropped, never sent to the API.
    assert.deepEqual(
      parseAdminPaymentsParams(read({ from: "2026-12-09", to: "2026-12-01" })),
      { page: 1 },
    );
    // Malformed date: dropped as well.
    assert.deepEqual(parseAdminPaymentsParams(read({ from: "yesterday" })), {
      page: 1 },
    );
  });

  test("drops unknown enum values", () => {
    assert.deepEqual(
      parseAdminPaymentsParams(
        read({ kind: "BITCOIN", method: "CARRIER_PIGEON", status: "MAYBE" }),
      ),
      { page: 1 },
    );
  });

  test("build emits only valid values and round-trips through the href", () => {
    const query = buildAdminPaymentsQuery({
      kind: "COD",
      method: "BOGUS",
      status: "PAID",
      from: "2026-12-01",
      to: "2026-12-01",
      page: 3,
    });
    const params = new URLSearchParams(query.slice(1));
    assert.equal(params.get("kind"), "COD");
    assert.equal(params.get("method"), null);
    assert.equal(params.get("status"), "PAID");
    assert.equal(params.get("from"), "2026-12-01");
    assert.equal(params.get("to"), "2026-12-01");
    assert.equal(params.get("page"), "3");
    assert.equal(params.get("limit"), String(ADMIN_LIST_PAGE_SIZE));

    const href = buildAdminPaymentsHref("/admin/payments", {
      kind: "PREPAID",
      status: "FAILED",
      page: 2,
    });
    assert.equal(href, "/admin/payments?kind=PREPAID&status=FAILED&page=2");
    const url = new URL(href, "http://localhost");
    const parsed = parseAdminPaymentsParams((name) =>
      url.searchParams.get(name) ?? undefined,
    );
    assert.deepEqual(parsed, { kind: "PREPAID", status: "FAILED", page: 2 });
  });
});

describe("user list params", () => {
  test("defaults to page 1 with no filters", () => {
    assert.deepEqual(parseAdminUsersParams(read({})), { page: 1 });
  });

  test("keeps role, status and a trimmed search", () => {
    assert.deepEqual(
      parseAdminUsersParams(
        read({ role: "OPERATOR", status: "ACTIVE", search: "  rafiq  ", page: "2" }),
      ),
      { role: "OPERATOR", accountStatus: "ACTIVE", search: "rafiq", page: 2 },
    );
  });

  test("drops unknown role/status values", () => {
    assert.deepEqual(
      parseAdminUsersParams(read({ role: "SUPERUSER", status: "BANNED" })),
      { page: 1 },
    );
  });

  test("build and href agree on the wire parameters", () => {
    const query = buildAdminUsersQuery({ role: "CUSTOMER", page: 2 });
    const params = new URLSearchParams(query.slice(1));
    assert.equal(params.get("role"), "CUSTOMER");
    assert.equal(params.get("limit"), String(ADMIN_LIST_PAGE_SIZE));

    const href = buildAdminUsersHref("/admin/users", {
      role: "CUSTOMER",
      accountStatus: "SUSPENDED",
      search: "a@b.test",
      page: 2,
    });
    const url = new URL(href, "http://localhost");
    assert.deepEqual(
      parseAdminUsersParams((name) => url.searchParams.get(name) ?? undefined),
      { role: "CUSTOMER", accountStatus: "SUSPENDED", search: "a@b.test", page: 2 },
    );
  });
});

describe("formatting", () => {
  test("formats poisha as taka with thousands separators", () => {
    assert.equal(formatMoney(0), "৳0.00");
    assert.equal(formatMoney(15000), "৳150.00");
    assert.equal(formatMoney(123456789), "৳1,234,567.89");
    assert.equal(formatMoney(Number.NaN), "—");
  });

  test("labels the dashboard period", () => {
    assert.equal(periodLabel({ from: null, to: null }), "All time");
    assert.equal(periodLabel({ from: "2026-12-01", to: "2026-12-01" }), "2026-12-01");
    assert.equal(
      periodLabel({ from: "2026-12-01", to: "2026-12-09" }),
      "2026-12-01 → 2026-12-09",
    );
    assert.equal(periodLabel({ from: "2026-12-01", to: null }), "Since 2026-12-01");
    assert.equal(periodLabel({ from: null, to: "2026-12-09" }), "Until 2026-12-09");
  });

  test("summarises pagination with a pluralised noun", () => {
    assert.equal(
      pageSummary({ page: 1, limit: 20, total: 1, totalPages: 1 }, "branch"),
      "Page 1 of 1 · 1 branch",
    );
    assert.equal(
      pageSummary({ page: 2, limit: 20, total: 42, totalPages: 3 }, "row"),
      "Page 2 of 3 · 42 rows",
    );
  });
});
