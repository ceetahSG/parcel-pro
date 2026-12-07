/**
 * Unit tests for the booking form's pure logic (Stage 10).
 *
 * Runs with Node's built-in test runner and native TypeScript type stripping
 * (`npm test` → `node --test tests/*.test.ts`) — no test dependencies. The
 * server side of every flow is covered end-to-end by api/tests/parcel.test.ts;
 * these tests lock the client to the verified API contracts.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  activeBranches,
  branchIdOf,
  buildBookingPayload,
  buildQuoteRequest,
  describeQuoteError,
  districtSuggestions,
  formatPoisha,
  initialBookingForm,
  mapBookingServerError,
  resolveIdempotencyKey,
  toGrams,
  toPoisha,
  totalDuePoisha,
  validateBookingForm,
  type BookingFormState,
} from "../src/lib/booking.ts";

const validForm = (): BookingFormState => ({
  senderName: "Nadia Rahman",
  senderPhone: "01712345678",
  senderAddress: "House 12, Road 5, Dhanmondi",
  senderDistrict: "Dhaka",
  senderArea: "Dhanmondi",
  senderDivision: "Dhaka",
  receiverName: "Rafi Ahmed",
  receiverPhone: "+8801812345678",
  receiverAddress: "Kazir Dewri, Agrabad",
  receiverDistrict: "Chattogram",
  receiverArea: "Agrabad",
  receiverDivision: "Chattogram",
  category: "Documents",
  description: "Important documents",
  weightKg: "1.5",
  declaredValueTaka: "10.50",
  deliveryInstructions: "Call before delivery",
  paymentMethod: "PREPAID",
  codAmountTaka: "",
  originBranchId: "6b13c0c108bc762335a78f88",
  destinationBranchId: "6b13bf645be9cf018ec31486",
});

describe("initialBookingForm", () => {
  test("prefills sender name and phone from the profile, nothing else", () => {
    const form = initialBookingForm({ name: "  Nadia Rahman ", phone: "01712345678" });
    assert.equal(form.senderName, "Nadia Rahman");
    assert.equal(form.senderPhone, "01712345678");
    assert.equal(form.receiverName, "");
    assert.equal(form.weightKg, "");
    assert.equal(form.originBranchId, "");
    assert.equal(form.paymentMethod, "PREPAID");
  });

  test("tolerates a missing profile phone", () => {
    const form = initialBookingForm({ name: "Nadia", phone: null });
    assert.equal(form.senderPhone, "");
    const anonymous = initialBookingForm();
    assert.equal(anonymous.senderName, "");
  });
});

describe("validateBookingForm", () => {
  test("accepts a complete, valid form", () => {
    assert.deepEqual(validateBookingForm(validForm()), {});
  });

  test("flags every required field on an empty form", () => {
    const errors = validateBookingForm(initialBookingForm());
    for (const field of [
      "senderName",
      "senderPhone",
      "senderAddress",
      "senderDistrict",
      "senderArea",
      "senderDivision",
      "receiverName",
      "receiverPhone",
      "receiverAddress",
      "receiverDistrict",
      "receiverArea",
      "receiverDivision",
      "description",
      "weightKg",
      "originBranchId",
      "destinationBranchId",
    ]) {
      assert.ok(errors[field as keyof typeof errors], `expected error for ${field}`);
    }
    assert.equal(
      validateBookingForm({ ...validForm(), description: "" }).description,
      "Description is required.",
    );
  });

  test("rejects invalid Bangladeshi phone numbers", () => {
    const errors = validateBookingForm({ ...validForm(), senderPhone: "12345" });
    assert.match(String(errors.senderPhone), /Bangladeshi mobile number/);
    assert.ok(
      validateBookingForm({ ...validForm(), receiverPhone: "0123456789" }).receiverPhone,
      "012… is outside the 1[3-9] prefix range",
    );
    assert.deepEqual(validateBookingForm({ ...validForm(), senderPhone: " 01712345678 " }), {});
  });

  test("enforces whole-gram weights", () => {
    assert.equal(toGrams("1.5"), 1500);
    assert.equal(toGrams("0.001"), 1);
    assert.equal(toGrams("0"), null);
    assert.equal(toGrams("-2"), null);
    assert.equal(toGrams("abc"), null);
    assert.equal(toGrams("1.2345"), null, "4 decimal places in kg is not whole grams");
    assert.equal(toGrams(""), null);
    assert.equal(validateBookingForm({ ...validForm(), weightKg: "0" }).weightKg !== undefined, true);
    assert.equal(validateBookingForm({ ...validForm(), weightKg: "1.2345" }).weightKg !== undefined, true);
    assert.deepEqual(validateBookingForm({ ...validForm(), weightKg: "2" }), {});
  });

  test("validates optional money fields only when provided", () => {
    assert.deepEqual(validateBookingForm({ ...validForm(), declaredValueTaka: "" }), {});
    assert.ok(validateBookingForm({ ...validForm(), declaredValueTaka: "-5" }).declaredValueTaka);
    assert.ok(validateBookingForm({ ...validForm(), declaredValueTaka: "10.999" }).declaredValueTaka);
    assert.deepEqual(validateBookingForm({ ...validForm(), declaredValueTaka: "0" }), {});
  });

  test("rejects HTML in free-text fields", () => {
    const errors = validateBookingForm({
      ...validForm(),
      description: "<script>alert(1)</script>",
    });
    assert.match(String(errors.description), /HTML/);
    const htmlName = validateBookingForm({ ...validForm(), senderName: "<b>Nadia</b>" });
    assert.match(String(htmlName.senderName), /HTML/);
  });

  test("applies COD rules and ignores the COD amount for prepaid", () => {
    const cod = { ...validForm(), paymentMethod: "COD" as const, codAmountTaka: "" };
    assert.ok(validateBookingForm(cod).codAmountTaka, "COD requires an amount (0 allowed)");
    assert.deepEqual(validateBookingForm({ ...cod, codAmountTaka: "0" }), {});
    assert.deepEqual(validateBookingForm({ ...cod, codAmountTaka: "50.25" }), {});
    assert.ok(validateBookingForm({ ...cod, codAmountTaka: "-1" }).codAmountTaka);
    // Prepaid never sends the field, so a leftover value is not an error.
    assert.deepEqual(validateBookingForm({ ...validForm(), codAmountTaka: "50" }), {});
  });

  test("category is optional but bounded when present", () => {
    assert.deepEqual(validateBookingForm({ ...validForm(), category: "" }), {});
    assert.ok(validateBookingForm({ ...validForm(), category: "x" }).category);
    assert.ok(validateBookingForm({ ...validForm(), category: "y".repeat(51) }).category);
  });
});

describe("formatting and totals (display only)", () => {
  test("formats poisha as taka", () => {
    assert.equal(formatPoisha(14000), "৳140.00");
    assert.equal(formatPoisha(1050), "৳10.50");
    assert.equal(formatPoisha(0), "৳0.00");
  });

  test("converts taka to integer poisha without silent rounding", () => {
    assert.equal(toPoisha("10.5"), 1050);
    assert.equal(toPoisha("0"), 0);
    assert.equal(toPoisha("500"), 50000);
    assert.equal(toPoisha(""), null, "empty means 'not provided'");
    assert.equal(toPoisha("-1"), null);
    assert.equal(toPoisha("10.999"), null, "more than 2 decimals is rejected");
    assert.equal(toPoisha("abc"), null);
  });

  test("sums the quoted charge and COD amount for the displayed total", () => {
    assert.equal(totalDuePoisha(14000, 0), 14000);
    assert.equal(totalDuePoisha(14000, 50000), 64000);
  });
});

describe("buildBookingPayload", () => {
  test("produces exactly the documented body — no server-owned fields", () => {
    const payload = buildBookingPayload(validForm());
    assert.deepEqual(Object.keys(payload).sort(), [
      "category",
      "declaredValuePoisha",
      "deliveryInstructions",
      "description",
      "destinationBranchId",
      "originBranchId",
      "paymentMethod",
      "receiver",
      "sender",
      "weightGrams",
    ]);
    for (const forbidden of [
      "customerId",
      "status",
      "parcelStatus",
      "paymentStatus",
      "trackingId",
      "deliveryCharge",
      "deliveryFeePoisha",
      "totalDuePoisha",
      "clientRequestId",
    ]) {
      assert.equal(forbidden in payload, false, `${forbidden} must never be sent`);
    }
    assert.equal(payload.weightGrams, 1500);
    assert.equal(payload.declaredValuePoisha, 1050);
    assert.equal(payload.paymentMethod, "PREPAID");
    assert.equal("codProductAmountPoisha" in payload, false);
  });

  test("builds party objects with the exact API keys", () => {
    const payload = buildBookingPayload(validForm());
    assert.deepEqual(Object.keys(payload.sender).sort(), [
      "addressLine",
      "area",
      "district",
      "division",
      "name",
      "phone",
    ]);
    assert.equal(payload.sender.name, "Nadia Rahman");
    assert.equal(payload.receiver.division, "Chattogram");
    assert.equal(payload.receiver.addressLine, "Kazir Dewri, Agrabad");
    // Phones travel as typed; the API normalises them to +8801XXXXXXXXX.
    assert.equal(payload.sender.phone, "01712345678");
  });

  test("trims text and omits empty optional fields", () => {
    const payload = buildBookingPayload({
      ...validForm(),
      description: "  Padded description  ",
      category: "   ",
      deliveryInstructions: "",
      declaredValueTaka: "",
    });
    assert.equal(payload.description, "Padded description");
    assert.equal("category" in payload, false);
    assert.equal("deliveryInstructions" in payload, false);
    assert.equal("declaredValuePoisha" in payload, false);
  });

  test("sends the COD amount only for COD bookings", () => {
    const cod = buildBookingPayload({
      ...validForm(),
      paymentMethod: "COD",
      codAmountTaka: "50",
    });
    assert.equal(cod.codProductAmountPoisha, 5000);
    const codZero = buildBookingPayload({
      ...validForm(),
      paymentMethod: "COD",
      codAmountTaka: "0",
    });
    assert.equal(codZero.codProductAmountPoisha, 0);
    const prepaid = buildBookingPayload({ ...validForm(), codAmountTaka: "50" });
    assert.equal("codProductAmountPoisha" in prepaid, false);
  });
});

describe("buildQuoteRequest", () => {
  test("produces the documented fee-quote body", () => {
    assert.deepEqual(buildQuoteRequest(validForm()), {
      originBranchId: "6b13c0c108bc762335a78f88",
      destinationBranchId: "6b13bf645be9cf018ec31486",
      weightGrams: 1500,
    });
    const request = buildQuoteRequest(validForm())!;
    assert.deepEqual(Object.keys(request).sort(), [
      "destinationBranchId",
      "originBranchId",
      "weightGrams",
    ]);
    assert.equal("deliveryFeePoisha" in request, false, "the client never sends a price");
  });

  test("returns null until the form is quotable", () => {
    assert.equal(buildQuoteRequest({ ...validForm(), originBranchId: "" }), null);
    assert.equal(buildQuoteRequest({ ...validForm(), destinationBranchId: "" }), null);
    assert.equal(buildQuoteRequest({ ...validForm(), weightKg: "" }), null);
    assert.equal(buildQuoteRequest({ ...validForm(), weightKg: "0" }), null);
  });
});

describe("branch helpers", () => {
  const branches = [
    { id: "6b13c0c108bc762335a78f88", branchCode: "BR001", name: "Dhanmondi Branch", status: "ACTIVE", district: "Dhaka", area: "Dhanmondi" },
    { id: "6b13bf645be9cf018ec31486", branchCode: "BR002", name: "Central Branch", status: "INACTIVE", district: "Central", area: "Downtown" },
    { _id: "6b13d0000000000000000003", branchCode: "BR003", status: "ACTIVE", district: "Chattogram", area: "Agrabad" },
  ];

  test("offers only ACTIVE branches for selection", () => {
    const active = activeBranches(branches);
    assert.deepEqual(active.map((branch) => branch.branchCode), ["BR001", "BR003"]);
    assert.equal(active.length, 2);
  });

  test("reads the branch id from either serialization", () => {
    assert.equal(branchIdOf(branches[0]), "6b13c0c108bc762335a78f88");
    assert.equal(branchIdOf(branches[2]), "6b13d0000000000000000003");
    assert.equal(branchIdOf({ branchCode: "X" }), "");
  });

  test("derives unique, sorted district suggestions", () => {
    assert.deepEqual(districtSuggestions(branches), ["Central", "Chattogram", "Dhaka"]);
    assert.deepEqual(districtSuggestions([{ branchCode: "X" }]), []);
  });
});

describe("resolveIdempotencyKey (duplicate submission prevention)", () => {
  test("generates one key per payload and reuses it for identical retries", () => {
    let generated = 0;
    const gen = () => `key-${++generated}`;
    const payload = buildBookingPayload(validForm());

    const first = resolveIdempotencyKey(payload, null, gen);
    assert.equal(first.key, "key-1");

    // Identical retry (network error, double click) → same key → server replays.
    const retry = resolveIdempotencyKey(payload, first, gen);
    assert.equal(retry.key, "key-1");
    assert.equal(generated, 1);

    // Edited payload → fresh key → no 409 IDEMPOTENCY_CONFLICT.
    const edited = resolveIdempotencyKey(
      { ...payload, weightGrams: 2000 },
      first,
      gen,
    );
    assert.equal(edited.key, "key-2");
    assert.equal(generated, 2);
  });
});

describe("mapBookingServerError", () => {
  test("maps validation details onto the matching form fields", () => {
    const mapped = mapBookingServerError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "The submitted data is invalid.",
      details: [
        { field: "sender.name", message: "name must be at least 2 characters." },
        { field: "receiver.addressLine", message: "addressLine must be at least 5 characters." },
        { field: "weightGrams", message: "weightGrams must be an integer number of grams." },
        { field: "codProductAmountPoisha", message: "Must not be negative." },
        { field: "somethingUnknown", message: "ignored" },
        { message: "no field" },
      ],
      requestId: "req_abc",
    });
    assert.equal(mapped.fieldErrors.senderName, "name must be at least 2 characters.");
    assert.equal(mapped.fieldErrors.receiverAddress, "addressLine must be at least 5 characters.");
    assert.equal(mapped.fieldErrors.weightKg, "weightGrams must be an integer number of grams.");
    assert.equal(mapped.fieldErrors.codAmountTaka, "Must not be negative.");
    assert.equal("somethingUnknown" in mapped.fieldErrors, false);
    assert.equal(mapped.requestId, "req_abc");
    assert.equal(mapped.code, "VALIDATION_ERROR");
  });

  test("uses friendly copy for auth and state failures", () => {
    assert.match(
      mapBookingServerError({ status: 401, code: "UNAUTHENTICATED" }).message,
      /session has expired/,
    );
    assert.match(
      mapBookingServerError({ status: 403, code: "ACCOUNT_INACTIVE" }).message,
      /suspended or deactivated/,
    );
    assert.match(
      mapBookingServerError({ status: 403, code: "FORBIDDEN" }).message,
      /customer accounts/,
    );
    assert.match(
      mapBookingServerError({ status: 409, code: "IDEMPOTENCY_CONFLICT" }).message,
      /different details/,
    );
  });

  test("passes through server messages and survives unknown errors", () => {
    const config = mapBookingServerError({
      status: 503,
      code: "CONFIGURATION_ERROR",
      message: "No active pricing rule is configured.",
    });
    assert.equal(config.message, "No active pricing rule is configured.");
    assert.deepEqual(config.fieldErrors, {});

    const unknown = mapBookingServerError(null);
    assert.equal(unknown.code, "REQUEST_FAILED");
    assert.ok(unknown.message.length > 0);
  });
});

describe("describeQuoteError (pricing API failures)", () => {
  test("recognises a network failure (no HTTP status)", () => {
    const info = describeQuoteError(new TypeError("fetch failed"));
    assert.match(info.message, /Couldn't reach the pricing service/);
    assert.equal(info.field, undefined);
  });

  test("explains an unconfigured pricing service (503)", () => {
    const info = describeQuoteError({
      status: 503,
      code: "CONFIGURATION_ERROR",
      message: "No active pricing rule is configured.",
    });
    assert.match(info.message, /pricing/i);
    assert.equal(info.field, undefined);
  });

  test("attributes weight and branch failures to their fields", () => {
    const weight = describeQuoteError({
      status: 400,
      code: "INVALID_WEIGHT",
      message: "weightGrams must not exceed the configured maximum of 30000 grams.",
    });
    assert.equal(weight.field, "weightKg");
    assert.match(weight.message, /30000/);

    const destination = describeQuoteError({
      status: 400,
      code: "BRANCH_UNAVAILABLE",
      message: "Destination branch is not active.",
      details: [{ field: "destinationBranchId", message: "not active" }],
    });
    assert.equal(destination.field, "destinationBranchId");

    const origin = describeQuoteError({
      status: 400,
      code: "BRANCH_UNAVAILABLE",
      message: "Origin branch is not active.",
    });
    assert.equal(origin.field, "originBranchId");
  });

  test("falls back to the server message for anything else", () => {
    const info = describeQuoteError({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "The submitted data is invalid.",
      details: [{ field: "weightGrams", message: "must be an integer" }],
    });
    assert.equal(info.message, "The submitted data is invalid.");
    assert.equal(info.field, "weightKg");
  });
});
