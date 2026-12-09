/**
 * Unit tests for the operator dashboard/list display helpers (Stage 12).
 *
 * Runs on Node's built-in test runner (`npm test` → `node --test
 * tests/*.test.ts`). The server side of every operator flow is covered by
 * api/tests/operator.test.ts; these tests lock the client to the verified
 * API contracts (docs/api-design.md §5.8–§5.10) — especially that action
 * eligibility is only ever *rendered* from the server's `availableActions`.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  OPERATOR_ACTIONS,
  OPERATOR_ACTION_DESCRIPTIONS,
  OPERATOR_ACTION_LABELS,
  OPERATOR_FAILURE_REASONS,
  OPERATOR_LIST_VIEWS,
  OPERATOR_PARCELS_PAGE_SIZE,
  OPERATOR_STAT_CARDS,
  OPERATOR_VIEW_HINTS,
  OPERATOR_VIEW_LABELS,
  buildOperatorParcelsHref,
  buildOperatorParcelsQuery,
  candidateOperatorActions,
  formatWeightGrams,
  isOperatorAction,
  isOperatorFailureReason,
  isOperatorView,
  knownOperatorActions,
  operatorActionLabel,
  operatorFailureReasonOptions,
  operatorRowActions,
  parseTakaToPoisha,
  operatorViewLabel,
  parseOperatorSearchParams,
} from "../src/lib/operator-display.ts";

const read = (params: Record<string, string | undefined>) =>
  (name: string) => params[name];

describe("branch views", () => {
  test("defines all seven documented views with labels and hints", () => {
    assert.deepEqual([...OPERATOR_LIST_VIEWS], [
      "at_branch",
      "incoming",
      "booked_here",
      "destined_here",
      "awaiting_reception",
      "out_for_delivery",
      "failed",
    ]);
    for (const view of OPERATOR_LIST_VIEWS) {
      assert.ok(OPERATOR_VIEW_LABELS[view], `missing label for ${view}`);
      assert.ok(OPERATOR_VIEW_HINTS[view], `missing hint for ${view}`);
    }
    assert.equal(operatorViewLabel("incoming"), "Incoming");
    assert.equal(operatorViewLabel("awaiting_reception"), "Awaiting reception");
    // Unknown values fall back instead of leaking the raw enum.
    assert.equal(operatorViewLabel("teleport"), "Branch parcels");
  });

  test("recognises only valid views", () => {
    assert.ok(isOperatorView("failed"));
    assert.ok(!isOperatorView("FAILED"));
    assert.ok(!isOperatorView(""));
  });
});

describe("search params", () => {
  test("defaults to the at_branch view on page 1", () => {
    assert.deepEqual(parseOperatorSearchParams(read({})), {
      view: "at_branch",
      page: 1,
    });
  });

  test("keeps a known view, page and trimmed search", () => {
    assert.deepEqual(
      parseOperatorSearchParams(
        read({ view: "incoming", page: "3", search: "  PP-ABC  " }),
      ),
      { view: "incoming", page: 3, search: "PP-ABC" },
    );
  });

  test("collapses hand-edited junk so the API never sees a 400", () => {
    assert.deepEqual(
      parseOperatorSearchParams(read({ view: "teleport", page: "-4" })),
      { view: "at_branch", page: 1 },
    );
    assert.deepEqual(parseOperatorSearchParams(read({ page: "abc" })), {
      view: "at_branch",
      page: 1,
    });
    // Page 1 is the default and is never echoed as an explicit value.
    assert.deepEqual(parseOperatorSearchParams(read({ page: "1" })), {
      view: "at_branch",
      page: 1,
    });
    // Whitespace-only search is dropped.
    assert.deepEqual(parseOperatorSearchParams(read({ search: "   " })), {
      view: "at_branch",
      page: 1,
    });
  });
});

describe("query and href builders", () => {
  test("always sends the view and the documented page size", () => {
    const query = buildOperatorParcelsQuery({ view: "incoming" });
    const params = new URLSearchParams(query.slice(1));
    assert.equal(params.get("view"), "incoming");
    assert.equal(params.get("limit"), String(OPERATOR_PARCELS_PAGE_SIZE));
    assert.equal(params.get("page"), null);
    assert.equal(params.get("search"), null);
  });

  test("adds page and search only when they matter", () => {
    const params = new URLSearchParams(
      buildOperatorParcelsQuery({
        view: "failed",
        page: 2,
        search: " PP-1 ",
      }).slice(1),
    );
    assert.equal(params.get("view"), "failed");
    assert.equal(params.get("page"), "2");
    assert.equal(params.get("search"), "PP-1");
  });

  test("builds browser hrefs that round-trip through the parser", () => {
    const href = buildOperatorParcelsHref("/operator/parcels", {
      view: "awaiting_reception",
      page: 4,
      search: "PP-9",
    });
    const [path, query] = href.split("?");
    assert.equal(path, "/operator/parcels");
    const parsed = parseOperatorSearchParams(
      (name) => new URLSearchParams(query).get(name) ?? undefined,
    );
    assert.deepEqual(parsed, {
      view: "awaiting_reception",
      page: 4,
      search: "PP-9",
    });
    // Default values never bloat the URL.
    assert.equal(
      buildOperatorParcelsHref("/operator/parcels", { view: "at_branch" }),
      "/operator/parcels",
    );
    // Unknown views are dropped rather than sent to the API.
    assert.equal(
      buildOperatorParcelsHref("/operator/parcels", {
        view: "teleport" as (typeof OPERATOR_LIST_VIEWS)[number],
      }),
      "/operator/parcels",
    );
  });
});

describe("transition actions", () => {
  test("labels and describes operator transitions and collection actions", () => {
    assert.deepEqual([...OPERATOR_ACTIONS], [
      "receive-origin",
      "dispatch",
      "receive-destination",
      "out-for-delivery",
      "fail",
      "retry",
      "deliver",
      "collect-cod",
    ]);
    for (const action of OPERATOR_ACTIONS) {
      assert.ok(OPERATOR_ACTION_LABELS[action], `missing label for ${action}`);
      assert.ok(
        OPERATOR_ACTION_DESCRIPTIONS[action],
        `missing description for ${action}`,
      );
    }
    assert.equal(operatorActionLabel("receive-origin"), "Receive at origin");
    assert.equal(operatorActionLabel("nonsense"), "Update parcel");
    assert.ok(isOperatorAction("retry"));
    assert.ok(isOperatorAction("deliver"));
    assert.ok(isOperatorAction("collect-cod"));
  });

  test("parses cash input to integer poisha without accepting excess decimals", () => {
    assert.equal(parseTakaToPoisha("0.01"), 1);
    assert.equal(parseTakaToPoisha("12.3"), 1230);
    assert.equal(parseTakaToPoisha("12"), 1200);
    assert.equal(parseTakaToPoisha("12.345"), null);
    assert.equal(parseTakaToPoisha("-1"), null);
    assert.equal(parseTakaToPoisha(""), null);
  });

  test("candidates follow the §3 status table", () => {
    const branches = { origin: { id: "o1" }, destination: { id: "d1" } };
    const row = (status: string, same = false) => ({
      status,
      origin: same ? { id: "x1" } : branches.origin,
      destination: same ? { id: "x1" } : branches.destination,
    });

    assert.deepEqual(candidateOperatorActions(row("BOOKED")), ["receive-origin"]);
    assert.deepEqual(candidateOperatorActions(row("RECEIVED_AT_ORIGIN")), [
      "dispatch",
    ]);
    assert.deepEqual(candidateOperatorActions(row("IN_TRANSIT")), [
      "receive-destination",
    ]);
    assert.deepEqual(candidateOperatorActions(row("RECEIVED_AT_DESTINATION")), [
      "out-for-delivery",
    ]);
    assert.deepEqual(candidateOperatorActions(row("OUT_FOR_DELIVERY")), ["fail"]);
    assert.deepEqual(candidateOperatorActions(row("DELIVERY_FAILED")), ["retry"]);
    // Terminal statuses offer nothing.
    assert.deepEqual(candidateOperatorActions(row("DELIVERED")), []);
    assert.deepEqual(candidateOperatorActions(row("CANCELLED")), []);
    // Same-branch parcels skip dispatch (§5.10) and go straight out.
    assert.deepEqual(
      candidateOperatorActions(row("RECEIVED_AT_ORIGIN", true)),
      ["out-for-delivery"],
    );
  });

  test("row actions merge candidates with the server's availableActions", () => {
    const base = {
      status: "RECEIVED_AT_ORIGIN",
      origin: { id: "o1" },
      destination: { id: "d1" },
    };

    // Server says only dispatch applies → single enabled button.
    assert.deepEqual(
      operatorRowActions({ ...base, availableActions: ["dispatch"] }),
      ["dispatch"],
    );
    // Ineligible candidates are still rendered (they show as disabled).
    assert.deepEqual(
      operatorRowActions({ ...base, availableActions: [] }),
      ["dispatch"],
    );
    // A server rule the client doesn't mirror still gets a button.
    assert.deepEqual(
      operatorRowActions({ ...base, availableActions: ["dispatch", "retry"] }),
      ["dispatch", "retry"],
    );
    // Unknown action strings from a future server never reach the UI.
    assert.deepEqual(knownOperatorActions(["dispatch", "teleport"]), [
      "dispatch",
    ]);
  });
});

describe("formatting", () => {
  test("formats weights in g below 1 kg and kg above", () => {
    assert.equal(formatWeightGrams(500), "500 g");
    assert.equal(formatWeightGrams(1000), "1 kg");
    assert.equal(formatWeightGrams(1500), "1.5 kg");
    assert.equal(formatWeightGrams(1234), "1.23 kg");
    assert.equal(formatWeightGrams(2500), "2.5 kg");
    // Defensive: a corrupt value renders as a dash, never NaN.
    assert.equal(formatWeightGrams(Number.NaN), "—");
    assert.equal(formatWeightGrams(-5), "—");
  });

  test("offers the approved failure-reason enum with human labels", () => {
    assert.deepEqual([...OPERATOR_FAILURE_REASONS], [
      "RECIPIENT_UNAVAILABLE",
      "WRONG_ADDRESS",
      "RECIPIENT_REFUSED",
      "PHONE_UNREACHABLE",
      "OTHER",
    ]);
    assert.ok(isOperatorFailureReason("WRONG_ADDRESS"));
    assert.ok(!isOperatorFailureReason("ALIENS"));

    const options = operatorFailureReasonOptions();
    assert.equal(options.length, 5);
    assert.deepEqual(options[0], {
      value: "RECIPIENT_UNAVAILABLE",
      label: "Recipient unavailable",
    });
    assert.equal(
      options.find((option) => option.value === "WRONG_ADDRESS")?.label,
      "Wrong address",
    );
  });
});

describe("dashboard stat cards", () => {
  test("maps every non-COD count to a valid list view exactly once", () => {
    const keys = OPERATOR_STAT_CARDS.map((card) => card.key);
    assert.deepEqual([...keys], [
      "awaitingReception",
      "atBranchNow",
      "readyToSend",
      "incoming",
      "outForDelivery",
      "failed",
      "delivered",
    ]);
    assert.equal(new Set(keys).size, keys.length);
    for (const card of OPERATOR_STAT_CARDS) {
      assert.ok(isOperatorView(card.view), `${card.key} → bad view`);
      assert.ok(card.label.length > 0);
    }
  });
});
