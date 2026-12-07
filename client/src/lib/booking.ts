/**
 * Pure booking-form logic for the customer booking page (Stage 10).
 *
 * No React, no fetch and no `@/` value imports, so `node --test` can execute
 * this file directly (client/tests/booking.test.ts). It mirrors two verified
 * backend contracts — `POST /api/v1/parcels` (docs/api-design.md §5.2) and
 * `POST /api/v1/public/fee-quotes` (§5.1) — and deliberately contains no
 * delivery-price arithmetic beyond summing server-quoted values for display.
 * The frontend never computes or trusts a charge: quotes come from the
 * pricing API, and the booking API recomputes the fee server-side.
 */
import type { PublicBranch } from "./user-display";

export type PaymentMethod = "PREPAID" | "COD";

/** Flat, controlled-input state for the multi-section booking form. */
export interface BookingFormState {
  senderName: string;
  senderPhone: string;
  senderAddress: string;
  senderDistrict: string;
  senderArea: string;
  senderDivision: string;
  receiverName: string;
  receiverPhone: string;
  receiverAddress: string;
  receiverDistrict: string;
  receiverArea: string;
  receiverDivision: string;
  category: string;
  description: string;
  /** Weight as typed by the user, in kilograms (converted to integer grams). */
  weightKg: string;
  /** Declared value as typed, in taka (converted to integer poisha). */
  declaredValueTaka: string;
  deliveryInstructions: string;
  paymentMethod: PaymentMethod;
  /** COD product amount as typed, in taka (integer poisha when sent). */
  codAmountTaka: string;
  originBranchId: string;
  destinationBranchId: string;
}

/** Form field keys plus `form` for form-level messages. */
export type BookingField = keyof BookingFormState | "form";
export type BookingFieldErrors = Partial<Record<BookingField, string>>;

/** Bangladesh's eight administrative divisions (booking API requires one per party). */
export const BD_DIVISIONS = [
  "Barishal",
  "Chattogram",
  "Dhaka",
  "Khulna",
  "Mymensingh",
  "Rajshahi",
  "Rangpur",
  "Sylhet",
] as const;

/** Same rule the API applies (api/src/utils/validation.ts BD_PHONE_REGEX). */
const BD_PHONE_REGEX = /^(?:\+?880|0)1[3-9]\d{8}$/;
/** Same rule the API's `plainText` applies to every free-text field. */
const CONTAINS_HTML = /<[^>]*>/;

/**
 * Structural view of `ApiClientError` (src/lib/api-client.ts) so this module
 * never imports it: tests pass plain objects, the form passes real errors.
 */
export interface BookingApiErrorLike {
  status?: number;
  code?: string;
  message?: string;
  details?: { field?: string; message: string }[];
  requestId?: string;
}

// ---------------------------------------------------------------------------
// Unit conversions (integer grams / integer poisha — never fractional money)
// ---------------------------------------------------------------------------

/**
 * Kilograms → integer grams, or `null` when the input is not a positive
 * weight expressible in whole grams (mirrors the API's integer requirement).
 */
export const toGrams = (raw: string): number | null => {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const kg = Number(trimmed);
  if (!Number.isFinite(kg) || kg <= 0) return null;
  const grams = kg * 1000;
  if (Math.abs(grams - Math.round(grams)) > 1e-6) return null;
  const rounded = Math.round(grams);
  return rounded >= 1 ? rounded : null;
};

/**
 * Taka → integer poisha, or `null` when the input is invalid. An empty string
 * maps to `null` (the field is optional); negative or >2-decimal inputs are
 * invalid so no value is ever silently rounded.
 */
export const toPoisha = (raw: string): number | null => {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const taka = Number(trimmed);
  if (!Number.isFinite(taka) || taka < 0) return null;
  const poisha = taka * 100;
  if (Math.abs(poisha - Math.round(poisha)) > 1e-6) return null;
  return Math.round(poisha);
};

/** Integer poisha → display string ("৳140.00"). Presentation only. */
export const formatPoisha = (poisha: number): string =>
  `৳${(poisha / 100).toFixed(2)}`;

/**
 * Display-only total: server-quoted delivery charge + the COD amount the
 * customer entered. The authoritative total comes back from the booking API.
 */
export const totalDuePoisha = (
  deliveryFeePoisha: number,
  codProductAmountPoisha: number,
): number => deliveryFeePoisha + codProductAmountPoisha;

// ---------------------------------------------------------------------------
// Form lifecycle
// ---------------------------------------------------------------------------

/** Fresh form state; sender name/phone are pre-filled from the profile. */
export const initialBookingForm = (user?: {
  name?: string | null;
  phone?: string | null;
}): BookingFormState => ({
  senderName: user?.name?.trim() ?? "",
  senderPhone: user?.phone?.trim() ?? "",
  senderAddress: "",
  senderDistrict: "",
  senderArea: "",
  senderDivision: "",
  receiverName: "",
  receiverPhone: "",
  receiverAddress: "",
  receiverDistrict: "",
  receiverArea: "",
  receiverDivision: "",
  category: "",
  description: "",
  weightKg: "",
  declaredValueTaka: "",
  deliveryInstructions: "",
  paymentMethod: "PREPAID",
  codAmountTaka: "",
  originBranchId: "",
  destinationBranchId: "",
});

// ---------------------------------------------------------------------------
// Client-side validation (mirrors the documented API rules so users see
// errors before a request; the server remains the authority)
// ---------------------------------------------------------------------------

export const validateBookingForm = (state: BookingFormState): BookingFieldErrors => {
  const errors: BookingFieldErrors = {};

  const text = (
    key: BookingField,
    raw: string,
    label: string,
    min: number,
    max: number,
  ): void => {
    const value = raw.trim();
    if (!value) {
      errors[key] = `${label} is required.`;
      return;
    }
    if (value.length < min) {
      errors[key] = `${label} must be at least ${min} characters.`;
      return;
    }
    if (value.length > max) {
      errors[key] = `${label} must be at most ${max} characters.`;
      return;
    }
    if (CONTAINS_HTML.test(value)) {
      errors[key] = `${label} must not contain HTML tags.`;
    }
  };

  const optionalText = (
    key: BookingField,
    raw: string,
    label: string,
    min: number,
    max: number,
  ): void => {
    const value = raw.trim();
    if (!value) return;
    if (value.length < min || value.length > max) {
      errors[key] = `${label} must be ${min}–${max} characters.`;
      return;
    }
    if (CONTAINS_HTML.test(value)) {
      errors[key] = `${label} must not contain HTML tags.`;
    }
  };

  const phone = (key: BookingField, raw: string, label: string): void => {
    const value = raw.trim();
    if (!value) {
      errors[key] = `${label} is required.`;
      return;
    }
    if (!BD_PHONE_REGEX.test(value)) {
      errors[key] =
        "Phone must be a valid Bangladeshi mobile number (e.g. 01712345678).";
    }
  };

  text("senderName", state.senderName, "Sender name", 2, 100);
  phone("senderPhone", state.senderPhone, "Sender phone");
  text("senderAddress", state.senderAddress, "Sender address", 5, 300);
  text("senderDistrict", state.senderDistrict, "Sender district", 2, 50);
  text("senderArea", state.senderArea, "Sender area", 2, 100);
  text("senderDivision", state.senderDivision, "Sender division", 2, 50);

  text("receiverName", state.receiverName, "Receiver name", 2, 100);
  phone("receiverPhone", state.receiverPhone, "Receiver phone");
  text("receiverAddress", state.receiverAddress, "Receiver address", 5, 300);
  text("receiverDistrict", state.receiverDistrict, "Receiver district", 2, 50);
  text("receiverArea", state.receiverArea, "Receiver area", 2, 100);
  text("receiverDivision", state.receiverDivision, "Receiver division", 2, 50);

  text("description", state.description, "Description", 1, 500);
  optionalText("category", state.category, "Category", 2, 50);
  optionalText(
    "deliveryInstructions",
    state.deliveryInstructions,
    "Delivery instructions",
    1,
    500,
  );

  if (!state.weightKg.trim()) {
    errors.weightKg = "Weight is required.";
  } else if (toGrams(state.weightKg) === null) {
    errors.weightKg =
      "Weight must be greater than 0 with at most 3 decimal places in kg (whole grams).";
  }

  if (state.declaredValueTaka.trim() && toPoisha(state.declaredValueTaka) === null) {
    errors.declaredValueTaka =
      "Declared value must be 0 or more with at most 2 decimal places.";
  }

  if (!state.originBranchId) errors.originBranchId = "Select an origin branch.";
  if (!state.destinationBranchId) {
    errors.destinationBranchId = "Select a destination branch.";
  }

  if (state.paymentMethod === "COD") {
    if (!state.codAmountTaka.trim()) {
      errors.codAmountTaka = "COD product amount is required (0 is allowed).";
    } else if (toPoisha(state.codAmountTaka) === null) {
      errors.codAmountTaka =
        "COD amount must be 0 or more with at most 2 decimal places.";
    }
  }

  return errors;
};

// ---------------------------------------------------------------------------
// Request builders — exact backend contracts, server-owned fields absent
// ---------------------------------------------------------------------------

export interface BookingPartyPayload {
  name: string;
  phone: string;
  addressLine: string;
  area: string;
  district: string;
  division: string;
}

/**
 * Body for `POST /api/v1/parcels`. Note what is NOT here: `customerId`,
 * `status`, `paymentStatus`, `trackingId`, `deliveryCharge`/`deliveryFeePoisha`
 * — the API rejects unknown keys (`.strict()`) and derives all of them.
 */
export interface CreateParcelRequest {
  originBranchId: string;
  destinationBranchId: string;
  sender: BookingPartyPayload;
  receiver: BookingPartyPayload;
  weightGrams: number;
  declaredValuePoisha?: number;
  category?: string;
  description: string;
  deliveryInstructions?: string;
  paymentMethod: PaymentMethod;
  codProductAmountPoisha?: number;
}

const partyPayload = (values: {
  name: string;
  phone: string;
  address: string;
  area: string;
  district: string;
  division: string;
}): BookingPartyPayload => ({
  name: values.name.trim(),
  phone: values.phone.trim(),
  addressLine: values.address.trim(),
  area: values.area.trim(),
  district: values.district.trim(),
  division: values.division.trim(),
});

/** Build the booking body from a validated form state. */
export const buildBookingPayload = (state: BookingFormState): CreateParcelRequest => {
  const payload: CreateParcelRequest = {
    originBranchId: state.originBranchId.trim(),
    destinationBranchId: state.destinationBranchId.trim(),
    sender: partyPayload({
      name: state.senderName,
      phone: state.senderPhone,
      address: state.senderAddress,
      area: state.senderArea,
      district: state.senderDistrict,
      division: state.senderDivision,
    }),
    receiver: partyPayload({
      name: state.receiverName,
      phone: state.receiverPhone,
      address: state.receiverAddress,
      area: state.receiverArea,
      district: state.receiverDistrict,
      division: state.receiverDivision,
    }),
    // Validation guarantees a non-null conversion before this is called.
    weightGrams: toGrams(state.weightKg) ?? 0,
    description: state.description.trim(),
    paymentMethod: state.paymentMethod,
  };

  const declaredValuePoisha = toPoisha(state.declaredValueTaka);
  if (declaredValuePoisha !== null) payload.declaredValuePoisha = declaredValuePoisha;

  const category = state.category.trim();
  if (category) payload.category = category;

  const instructions = state.deliveryInstructions.trim();
  if (instructions) payload.deliveryInstructions = instructions;

  // COD amount only ever travels with COD; prepaid omits it entirely (the API
  // rejects a non-zero amount for prepaid bookings).
  if (state.paymentMethod === "COD") {
    payload.codProductAmountPoisha = toPoisha(state.codAmountTaka) ?? 0;
  }

  return payload;
};

export interface FeeQuoteRequest {
  originBranchId: string;
  destinationBranchId: string;
  weightGrams: number;
}

/**
 * Body for `POST /api/v1/public/fee-quotes` (branch-ID mode), or `null` when
 * the form is not yet quotable. The frontend never sends a price.
 */
export const buildQuoteRequest = (
  state: BookingFormState,
): FeeQuoteRequest | null => {
  const weightGrams = toGrams(state.weightKg);
  if (!state.originBranchId || !state.destinationBranchId || weightGrams === null) {
    return null;
  }
  return {
    originBranchId: state.originBranchId,
    destinationBranchId: state.destinationBranchId,
    weightGrams,
  };
};

/** Response of `POST /api/v1/public/fee-quotes` — mirrors FeeQuoteResult. */
export interface FeeQuoteResponse {
  origin: { district: string };
  destination: { district: string };
  weightGrams: number;
  billableWeightKg: number;
  isDhakaToDhaka: boolean;
  baseFeePoisha: number;
  extraKg: number;
  extraKgFeePoisha: number;
  extraFeePoisha: number;
  deliveryFeePoisha: number;
  currency: string;
  pricingRuleId: string;
  pricingRuleVersion: number;
}

/** Branch summary embedded in booking responses (BranchSummary). */
export interface BookingBranchSummary {
  id: string;
  code: string;
  name: string;
  area: string;
  district: string;
}

/** Response of `POST /api/v1/parcels` — mirrors BookingResponse. */
export interface BookingResponse {
  id: string;
  trackingId: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  deliveryFeePoisha: number;
  codProductAmountPoisha: number;
  totalDuePoisha: number;
  originBranch: BookingBranchSummary;
  destinationBranch: BookingBranchSummary;
  estimatedDeliveryDate: string | null;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Branch helpers
// ---------------------------------------------------------------------------

/** Only ACTIVE branches are selectable (database-design §5.2). */
export const activeBranches = (branches: PublicBranch[]): PublicBranch[] =>
  branches.filter((branch) => branch.status === "ACTIVE");

/** Branch id from either serialization (`id` virtual or `_id`). */
export const branchIdOf = (branch: PublicBranch): string =>
  branch.id ?? branch._id ?? "";

/** Unique district names from the loaded branches, for input suggestions. */
export const districtSuggestions = (branches: PublicBranch[]): string[] => {
  const districts = branches
    .map((branch) => branch.district?.trim())
    .filter((district): district is string => Boolean(district));
  return [...new Set(districts)].sort((left, right) => left.localeCompare(right));
};

// ---------------------------------------------------------------------------
// Idempotency (api-design §8.1): same payload → same key; edited → new key
// ---------------------------------------------------------------------------

export interface IdempotencyAttempt {
  key: string;
  payloadJson: string;
}

/**
 * Reuse the previous `Idempotency-Key` only when the payload is byte-identical,
 * so a retry after a network error replays the original booking (200) while an
 * edited payload gets a fresh key instead of `409 IDEMPOTENCY_CONFLICT`.
 * `generateKey` is injected so tests stay deterministic.
 */
export const resolveIdempotencyKey = (
  payload: CreateParcelRequest,
  previous: IdempotencyAttempt | null,
  generateKey: () => string,
): IdempotencyAttempt => {
  const payloadJson = JSON.stringify(payload);
  if (previous && previous.payloadJson === payloadJson) return previous;
  return { key: generateKey(), payloadJson };
};

// ---------------------------------------------------------------------------
// Server error mapping (ApiClientError → form fields + friendly messages)
// ---------------------------------------------------------------------------

/** API detail field → form field. Unknown fields stay form-level. */
const FIELD_BY_API_FIELD: Record<string, BookingField> = {
  "sender.name": "senderName",
  "sender.phone": "senderPhone",
  "sender.addressLine": "senderAddress",
  "sender.district": "senderDistrict",
  "sender.area": "senderArea",
  "sender.division": "senderDivision",
  "receiver.name": "receiverName",
  "receiver.phone": "receiverPhone",
  "receiver.addressLine": "receiverAddress",
  "receiver.district": "receiverDistrict",
  "receiver.area": "receiverArea",
  "receiver.division": "receiverDivision",
  weightGrams: "weightKg",
  declaredValuePoisha: "declaredValueTaka",
  codProductAmountPoisha: "codAmountTaka",
  originBranchId: "originBranchId",
  destinationBranchId: "destinationBranchId",
  category: "category",
  description: "description",
  deliveryInstructions: "deliveryInstructions",
  paymentMethod: "paymentMethod",
};

/** Friendlier copy for codes whose raw message is unhelpful in the UI. */
const CODE_MESSAGES: Record<string, string> = {
  UNAUTHENTICATED: "Your session has expired. Please sign in again.",
  ACCOUNT_INACTIVE:
    "This account is suspended or deactivated, so it cannot book parcels.",
  FORBIDDEN: "Only active customer accounts can book parcels.",
  IDEMPOTENCY_CONFLICT:
    "This booking was already submitted with different details. Edit the form or start a new booking.",
  CONFLICT: "This booking conflicts with an existing record. Please try again.",
  INTERNAL_ERROR: "Something went wrong while booking. Please try again.",
  REQUEST_FAILED: "Booking failed. Please try again.",
};

export interface MappedBookingError {
  code: string;
  message: string;
  fieldErrors: BookingFieldErrors;
  requestId?: string;
}

/** Map a booking API error to per-field messages plus a form-level message. */
export const mapBookingServerError = (error: unknown): MappedBookingError => {
  const err = (error ?? {}) as BookingApiErrorLike;
  const code = err.code ?? "REQUEST_FAILED";
  const message =
    CODE_MESSAGES[code] ??
    (typeof err.message === "string" && err.message.trim()
      ? err.message
      : "Booking failed. Please try again.");

  const fieldErrors: BookingFieldErrors = {};
  for (const detail of err.details ?? []) {
    if (!detail?.field) continue;
    const field = FIELD_BY_API_FIELD[detail.field];
    if (field) fieldErrors[field] = detail.message;
  }

  return {
    code,
    message,
    fieldErrors,
    requestId: err.requestId,
  };
};

export interface QuoteErrorInfo {
  message: string;
  field?: BookingField;
}

/**
 * Turn a fee-quote failure into UI copy, attributing it to the offending
 * field when the API names one. A thrown value with no `status` is a network
 * failure (apiFetch only produces ApiClientError after a response).
 */
export const describeQuoteError = (error: unknown): QuoteErrorInfo => {
  const err = (error ?? null) as BookingApiErrorLike | null;
  const code = err?.code ?? "";
  const message =
    typeof err?.message === "string" && err.message.trim() ? err.message : "";

  if (typeof err?.status !== "number") {
    return {
      message: "Couldn't reach the pricing service. Check your connection and try again.",
    };
  }

  switch (code) {
    case "CONFIGURATION_ERROR":
      return {
        message:
          "Delivery pricing isn't configured yet, so the charge can't be calculated. Booking is unavailable until pricing is set up.",
      };
    case "INVALID_WEIGHT":
      return {
        message: message || "The weight is outside the range pricing supports.",
        field: "weightKg",
      };
    case "BRANCH_UNAVAILABLE": {
      const destination = err.details?.some(
        (detail) => detail.field === "destinationBranchId",
      );
      return {
        message: message || "The selected branch is unavailable.",
        field: destination ? "destinationBranchId" : "originBranchId",
      };
    }
    default: {
      const firstField = err.details?.find((detail) => detail.field)?.field;
      const field = firstField ? FIELD_BY_API_FIELD[firstField] : undefined;
      return {
        message: message || "The delivery charge couldn't be calculated. Please try again.",
        field,
      };
    }
  }
};
