/**
 * Unit tests for the parcel list/detail/timeline display helpers (Stage 11).
 *
 * Runs on Node's built-in test runner (`npm test` → `node --test
 * tests/*.test.ts`). The server side of every flow is covered by
 * api/tests/parcel.test.ts; these tests lock the client to the verified API
 * contracts — especially the UTC → Asia/Dhaka rendering requirement.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  PARCELS_PAGE_SIZE,
  buildParcelsHref,
  buildParcelsQuery,
  failureReasonLabel,
  formatDhakaDate,
  formatDhakaDateTime,
  parcelDetailHref,
  parcelStatusLabel,
  parcelStatusTone,
  parseParcelsSearchParams,
  paymentMethodLabel,
  paymentStatusLabel,
  paymentStatusTone,
} from "../src/lib/parcel-display.ts";

describe("status and payment labels", () => {
  test("maps every documented parcel status", () => {
    assert.equal(parcelStatusLabel("BOOKED"), "Booked");
    assert.equal(parcelStatusLabel("RECEIVED_AT_ORIGIN"), "Received at origin");
    assert.equal(parcelStatusLabel("IN_TRANSIT"), "In transit");
    assert.equal(
      parcelStatusLabel("RECEIVED_AT_DESTINATION"),
      "Received at destination",
    );
    assert.equal(parcelStatusLabel("OUT_FOR_DELIVERY"), "Out for delivery");
    assert.equal(parcelStatusLabel("DELIVERY_FAILED"), "Delivery failed");
    assert.equal(parcelStatusLabel("DELIVERED"), "Delivered");
    assert.equal(parcelStatusLabel("CANCELLED"), "Cancelled");
  });

  test("humanises an unknown status instead of leaking the raw enum", () => {
    assert.equal(parcelStatusLabel("SOME_NEW_STATUS"), "Some New Status");
  });

  test("maps payment statuses, methods and failure reasons", () => {
    assert.equal(paymentStatusLabel("UNPAID"), "Unpaid");
    assert.equal(paymentStatusLabel("PAID"), "Paid");
    assert.equal(paymentStatusLabel("REFUND_PENDING"), "Refund pending");
    assert.equal(paymentStatusLabel("WEIRD_ONE"), "Weird One");
    assert.equal(paymentMethodLabel("PREPAID"), "Prepaid");
    assert.equal(paymentMethodLabel("COD"), "Cash on delivery");
    assert.equal(failureReasonLabel("RECIPIENT_UNAVAILABLE"), "Recipient unavailable");
    assert.equal(failureReasonLabel("WRONG_ADDRESS"), "Wrong address");
    assert.equal(failureReasonLabel("MYSTERY"), "Mystery");
  });

  test("assigns badge tones: success/progress vs failure vs neutral", () => {
    assert.equal(parcelStatusTone("DELIVERED"), "default");
    assert.equal(parcelStatusTone("IN_TRANSIT"), "default");
    assert.equal(parcelStatusTone("BOOKED"), "secondary");
    assert.equal(parcelStatusTone("OUT_FOR_DELIVERY"), "secondary");
    assert.equal(parcelStatusTone("DELIVERY_FAILED"), "destructive");
    assert.equal(parcelStatusTone("CANCELLED"), "destructive");
    assert.equal(parcelStatusTone("UNKNOWN"), "outline");

    assert.equal(paymentStatusTone("PAID"), "default");
    assert.equal(paymentStatusTone("PENDING"), "secondary");
    assert.equal(paymentStatusTone("UNPAID"), "outline");
    assert.equal(paymentStatusTone("REFUNDED"), "outline");
  });
});

describe("UTC → Asia/Dhaka rendering", () => {
  test("renders a UTC instant in Bangladesh time (+06:00)", () => {
    // 09:00 UTC = 15:00 Dhaka the same day.
    assert.equal(formatDhakaDateTime("2026-12-06T09:00:00.000Z"), "6 Dec 2026, 3:00 PM");
    // Midnight-adjacent instants shift the calendar date forward.
    assert.equal(formatDhakaDateTime("2026-12-06T19:30:00.000Z"), "7 Dec 2026, 1:30 AM");
    // Late-evening Dhaka time is still the same calendar date.
    assert.equal(formatDhakaDateTime("2026-12-06T14:05:00.000Z"), "6 Dec 2026, 8:05 PM");
  });

  test("renders the date-only form in Asia/Dhaka too", () => {
    assert.equal(formatDhakaDate("2026-12-06T19:30:00.000Z"), "7 Dec 2026");
    assert.equal(formatDhakaDate("2026-12-06T09:00:00.000Z"), "6 Dec 2026");
  });

  test("never fabricates a date for a broken timestamp", () => {
    assert.equal(formatDhakaDateTime("not-a-date"), null);
    assert.equal(formatDhakaDateTime(""), null);
    assert.equal(formatDhakaDate("garbage"), null);
  });
});

describe("parcel list query building", () => {
  test("always sends an explicit page size", () => {
    assert.equal(PARCELS_PAGE_SIZE, 10);
    assert.equal(buildParcelsQuery(), `?limit=${PARCELS_PAGE_SIZE}`);
    assert.equal(buildParcelsQuery({}), `?limit=${PARCELS_PAGE_SIZE}`);
  });

  test("adds status and page only when they matter", () => {
    assert.equal(
      buildParcelsQuery({ status: "IN_TRANSIT" }),
      "?limit=10&status=IN_TRANSIT",
    );
    assert.equal(buildParcelsQuery({ page: 3 }), "?limit=10&page=3");
    assert.equal(
      buildParcelsQuery({ page: 2, status: "DELIVERED" }),
      "?limit=10&status=DELIVERED&page=2",
    );
    // Page 1 is the default and never appears in the URL.
    assert.equal(buildParcelsQuery({ page: 1, status: "BOOKED" }), "?limit=10&status=BOOKED");
  });

  test("ignores an unknown status so the API never 400s", () => {
    assert.equal(buildParcelsQuery({ status: "NOT_A_STATUS" }), "?limit=10");
    assert.equal(
      buildParcelsHref("/customer/parcels", { status: "NOT_A_STATUS" }),
      "/customer/parcels",
    );
  });

  test("sanitises hand-edited search params", () => {
    const read = (params: Record<string, string>) => (name: string) => params[name];

    assert.deepEqual(parseParcelsSearchParams(read({})), { page: 1 });
    assert.deepEqual(parseParcelsSearchParams(read({ page: "4" })), { page: 4 });
    assert.deepEqual(parseParcelsSearchParams(read({ page: "abc" })), { page: 1 });
    assert.deepEqual(parseParcelsSearchParams(read({ page: "0" })), { page: 1 });
    assert.deepEqual(parseParcelsSearchParams(read({ page: "-2" })), { page: 1 });
    assert.deepEqual(parseParcelsSearchParams(read({ status: "DELIVERED" })), {
      page: 1,
      status: "DELIVERED",
    });
    assert.deepEqual(parseParcelsSearchParams(read({ status: "hacked" })), { page: 1 });
    assert.deepEqual(
      parseParcelsSearchParams(read({ page: "2", status: "CANCELLED" })),
      { page: 2, status: "CANCELLED" },
    );
  });

  test("builds browser hrefs without the wire-level limit", () => {
    assert.equal(buildParcelsHref("/customer/parcels"), "/customer/parcels");
    assert.equal(
      buildParcelsHref("/customer/parcels", { page: 2 }),
      "/customer/parcels?page=2",
    );
    assert.equal(
      buildParcelsHref("/customer/parcels", { page: 1, status: "IN_TRANSIT" }),
      "/customer/parcels?status=IN_TRANSIT",
    );
  });

  test("builds the detail route for a parcel id", () => {
    assert.equal(
      parcelDetailHref("6b13c0c108bc762335a78f88"),
      "/customer/parcels/6b13c0c108bc762335a78f88",
    );
  });
});
