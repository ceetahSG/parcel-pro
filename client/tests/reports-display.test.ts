import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildParcelReportApiQuery,
  buildPaymentReportApiQuery,
  formatShortBdt,
  formatSuccessRate,
  parseParcelReportSearchParams,
  parsePaymentReportSearchParams,
} from "../src/lib/reports-display.ts";

describe("Stage 15 report display helpers", () => {
  it("parses and sanitizes parcel report search params", () => {
    const validId = "65f1a2b3c4d5e6f7a8b9c0d1";
    const parsed = parseParcelReportSearchParams({
      from: "2026-12-01",
      to: "2026-12-10",
      status: "DELIVERED",
      paymentMethod: "COD",
      paymentStatus: "PAID",
      originBranchId: validId,
      destinationBranchId: "not-an-id",
      search: " PP-123 ",
      sort: "trackingId:asc",
      page: "3",
    });

    assert.equal(parsed.from, "2026-12-01");
    assert.equal(parsed.to, "2026-12-10");
    assert.equal(parsed.status, "DELIVERED");
    assert.equal(parsed.paymentMethod, "COD");
    assert.equal(parsed.paymentStatus, "PAID");
    assert.equal(parsed.originBranchId, validId);
    assert.equal(parsed.destinationBranchId, undefined);
    assert.equal(parsed.search, "PP-123");
    assert.equal(parsed.sort, "trackingId:asc");
    assert.equal(parsed.page, 3);
  });

  it("drops inverted date ranges", () => {
    const parsed = parseParcelReportSearchParams({
      from: "2026-12-15",
      to: "2026-12-01",
    });
    assert.equal(parsed.from, undefined);
    assert.equal(parsed.to, undefined);
  });

  it("builds parcel and payment API queries with and without pagination", () => {
    const parcelQs = buildParcelReportApiQuery(
      {
        from: "2026-12-01",
        status: "BOOKED",
        sort: "createdAt:desc",
        page: 2,
      },
      { includePagination: false },
    );
    assert.equal(parcelQs, "from=2026-12-01&status=BOOKED");

    const payState = parsePaymentReportSearchParams({
      kind: "PREPAID",
      method: "SSLCOMMERZ",
      status: "PAID",
      search: "TXN-1",
      page: "2",
    });
    const payQs = buildPaymentReportApiQuery(payState);
    assert.equal(
      payQs,
      "kind=PREPAID&method=SSLCOMMERZ&status=PAID&search=TXN-1&page=2&limit=20",
    );
  });

  it("formats success rate and compact BDT amounts", () => {
    assert.equal(formatSuccessRate(null), "—");
    assert.equal(formatSuccessRate(87.5), "87.5%");
    assert.equal(formatShortBdt(6000), "৳60");
    assert.equal(formatShortBdt(250000), "৳2.5k");
  });
});
