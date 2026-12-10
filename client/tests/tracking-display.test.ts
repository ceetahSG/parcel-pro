/**
 * Unit tests for the public tracking display helpers (Stage 18).
 *
 * Runs on Node's built-in test runner (`npm test` → `node --test
 * tests/*.test.ts`). The server side of public tracking — projection
 * allow-list, ordering, rate limiting — is covered by
 * api/tests/public-tracking.test.ts; these tests lock the client to that
 * contract: failure classification, the timeline mapping (UTC in, no
 * private fields out) and the public labels.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ApiClientError } from "../src/lib/api-client.ts";
import {
  areaDistrictLabel,
  branchLocationLabel,
  classifyTrackLookup,
  toPublicTimelineItems,
} from "../src/lib/track-display.ts";

describe("track lookup classification", () => {
  test("maps each API failure onto the page's result state", () => {
    assert.equal(
      classifyTrackLookup(new ApiClientError(400, "VALIDATION_ERROR", "bad id")),
      "invalid",
    );
    assert.equal(
      classifyTrackLookup(new ApiClientError(404, "NOT_FOUND", "gone")),
      "not-found",
    );
    assert.equal(
      classifyTrackLookup(new ApiClientError(429, "RATE_LIMITED", "slow down")),
      "rate-limited",
    );
  });

  test("treats every other failure as a retryable error", () => {
    assert.equal(
      classifyTrackLookup(new ApiClientError(500, "INTERNAL_ERROR", "boom")),
      "error",
    );
    assert.equal(
      classifyTrackLookup(new ApiClientError(503, "SERVICE_UNAVAILABLE", "down")),
      "error",
    );
    assert.equal(classifyTrackLookup(new TypeError("fetch failed")), "error");
    assert.equal(classifyTrackLookup("plain string"), "error");
    assert.equal(classifyTrackLookup(undefined), "error");
  });
});

describe("public timeline mapping", () => {
  const events = [
    {
      sequence: 1,
      eventType: "BOOKED",
      status: "BOOKED",
      occurredAt: "2026-12-01T06:30:00.000Z",
      branch: null,
    },
    {
      sequence: 2,
      eventType: "DISPATCHED",
      status: "IN_TRANSIT",
      occurredAt: "2026-12-02T04:00:00.000Z",
      branch: { name: "Dhanmondi Hub", area: "Dhanmondi", district: "Dhaka" },
    },
  ];

  test("keeps chronological order and sequence numbers", () => {
    const items = toPublicTimelineItems(events);
    assert.deepEqual(
      items.map((item) => item.sequence),
      [1, 2],
    );
    assert.deepEqual(
      items.map((item) => item.occurredAt),
      ["2026-12-01T06:30:00.000Z", "2026-12-02T04:00:00.000Z"],
    );
    assert.equal(items[1].branch?.name, "Dhanmondi Hub");
  });

  test("exposes only the timeline component's fields — failure reasons stay null", () => {
    const items = toPublicTimelineItems(events);
    for (const item of items) {
      assert.deepEqual(Object.keys(item).sort(), [
        "branch",
        "eventType",
        "failureReason",
        "occurredAt",
        "sequence",
        "status",
      ]);
      assert.equal(item.failureReason, null);
    }
  });

  test("an empty history stays empty — nothing is generated client-side", () => {
    assert.deepEqual(toPublicTimelineItems([]), []);
  });
});

describe("public labels", () => {
  test("renders area/district or an em dash", () => {
    assert.equal(areaDistrictLabel(null), "—");
    assert.equal(areaDistrictLabel({ area: "Dhanmondi", district: "Dhaka" }), "Dhanmondi, Dhaka");
    assert.equal(areaDistrictLabel({ area: "", district: "Dhaka" }), "Dhaka");
  });

  test("renders a branch location or null when unavailable", () => {
    assert.equal(branchLocationLabel(null), null);
    assert.equal(
      branchLocationLabel({ name: "Agrabad Hub", area: "Agrabad", district: "Chattogram" }),
      "Agrabad Hub · Agrabad, Chattogram",
    );
  });
});
