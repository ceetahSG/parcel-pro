import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { Types } from 'mongoose';
import { z } from 'zod';
import { BRANCH_STATUSES } from '../src/constants/index.ts';
import { AppError } from '../src/utils/errors.js';
import {
  computeDeliveryFee,
  quoteFee,
  type FeeQuoteInput,
  type FeeQuoteResult,
  type PricingDeps,
  type QuotableBranch,
  type QuotableRule,
} from '../src/modules/pricing/pricing.service.ts';
import { feeQuoteSchema } from '../src/modules/pricing/pricing.validation.ts';

// Configure the environment before the app module is loaded; dotenv never
// overrides values that are already set, so this stays hermetic.
process.env.NODE_ENV ??= 'test';
process.env.PORT ??= '8080';
process.env.DATABASE_URL ??= 'mongodb://127.0.0.1:27017';
process.env.DATABASE_NAME ??= 'parcel-pro-test';
process.env.FRONTEND_URL ??= 'http://localhost:3000';

/**
 * Fixture rates = the documented brief values (business-workflows §5.4,
 * database-design §5.7 seeds). maxWeightGrams is a fixture only — the real
 * value is Q-04, still open.
 */
const rule = (overrides: Partial<QuotableRule> = {}): QuotableRule => ({
  _id: new Types.ObjectId(),
  version: 1,
  dhakaBaseFeePoisha: 6000,
  outsideBaseFeePoisha: 12000,
  extraKgFeePoisha: 2000,
  freeWeightKg: 1,
  maxWeightGrams: 30000,
  dhakaDistrict: 'Dhaka',
  effectiveFrom: new Date('2026-01-01T00:00:00Z'),
  active: true,
  createdByUserId: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  ...overrides,
});

const branch = (district: string, status: string = BRANCH_STATUSES.ACTIVE): QuotableBranch => ({
  district,
  status,
});

const depsWith = (
  branches: Record<string, QuotableBranch | null>,
  rules: QuotableRule[],
): PricingDeps => ({
  findBranchById: async (id) => branches[id] ?? null,
  findActiveRules: async () => rules,
});

const expectAppError = async (
  promise: Promise<unknown>,
  statusCode: number,
  code: string,
): Promise<void> => {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof AppError, `expected AppError, got: ${String(error)}`);
    assert.equal(error.statusCode, statusCode, `unexpected status for ${error.code}`);
    assert.equal(error.code, code);
    return true;
  });
};

const quote = (
  input: Partial<FeeQuoteInput>,
  deps: PricingDeps,
): Promise<FeeQuoteResult> =>
  quoteFee({ weightGrams: 1000, ...input } as FeeQuoteInput, deps);

// ---------------------------------------------------------------------------
// Pure calculation — docs/business-workflows.md §5.4 example table
// ---------------------------------------------------------------------------
describe('fee calculation: Dhaka to Dhaka', () => {
  const d2d = (weightGrams: number) =>
    computeDeliveryFee({
      rule: rule(),
      originDistrict: 'Dhaka',
      destinationDistrict: 'Dhaka',
      weightGrams,
    });

  it('charges ৳60 (6000 poisha) for 500 g', () => {
    const result = d2d(500);
    assert.equal(result.baseFeePoisha, 6000);
    assert.equal(result.billableWeightKg, 1);
    assert.equal(result.extraKg, 0);
    assert.equal(result.extraFeePoisha, 0);
    assert.equal(result.deliveryFeePoisha, 6000);
    assert.equal(result.isDhakaToDhaka, true);
    assert.equal(result.currency, 'BDT');
  });

  it('charges ৳60 for exactly 1 kg (boundary)', () => {
    const result = d2d(1000);
    assert.equal(result.billableWeightKg, 1);
    assert.equal(result.deliveryFeePoisha, 6000);
  });

  it('charges ৳80 for 1.5 kg (partial kilogram rounds up)', () => {
    const result = d2d(1500);
    assert.equal(result.billableWeightKg, 2);
    assert.equal(result.extraKg, 1);
    assert.equal(result.extraFeePoisha, 2000);
    assert.equal(result.deliveryFeePoisha, 8000);
  });

  it('charges ৳100 for 2.5 kg (multiple additional kilograms)', () => {
    const result = d2d(2500);
    assert.equal(result.billableWeightKg, 3);
    assert.equal(result.extraKg, 2);
    assert.equal(result.extraFeePoisha, 4000);
    assert.equal(result.deliveryFeePoisha, 10000);
  });

  it('adds ৳20 per kg for a partial extra kilogram (1001 g → 2 kg)', () => {
    const result = d2d(1001);
    assert.equal(result.billableWeightKg, 2);
    assert.equal(result.deliveryFeePoisha, 8000);
  });

  it('adds ৳20 per kg across many kilograms (4.5 kg → 5 billable kg)', () => {
    const result = d2d(4500);
    assert.equal(result.billableWeightKg, 5);
    assert.equal(result.extraKg, 4);
    assert.equal(result.extraFeePoisha, 8000);
    assert.equal(result.deliveryFeePoisha, 14000);
  });
});

describe('fee calculation: either side outside Dhaka', () => {
  const route = (originDistrict: string, destinationDistrict: string, weightGrams: number) =>
    computeDeliveryFee({
      rule: rule(),
      originDistrict,
      destinationDistrict,
      weightGrams,
    });

  it('charges ৳120 for Dhaka → Chattogram at exactly 1 kg (boundary)', () => {
    const result = route('Dhaka', 'Chattogram', 1000);
    assert.equal(result.isDhakaToDhaka, false);
    assert.equal(result.baseFeePoisha, 12000);
    assert.equal(result.billableWeightKg, 1);
    assert.equal(result.deliveryFeePoisha, 12000);
  });

  it('charges ৳160 for Dhaka → Chattogram at 2.2 kg', () => {
    const result = route('Dhaka', 'Chattogram', 2200);
    assert.equal(result.billableWeightKg, 3);
    assert.equal(result.extraKg, 2);
    assert.equal(result.extraFeePoisha, 4000);
    assert.equal(result.deliveryFeePoisha, 16000);
  });

  it('charges ৳120 for outside → outside (Chattogram → Sylhet) at 1 kg', () => {
    const result = route('Chattogram', 'Sylhet', 1000);
    assert.equal(result.isDhakaToDhaka, false);
    assert.equal(result.baseFeePoisha, 12000);
    assert.equal(result.deliveryFeePoisha, 12000);
  });

  it('charges ৳160 for outside → outside at 2.2 kg', () => {
    const result = route('Chattogram', 'Sylhet', 2200);
    assert.equal(result.deliveryFeePoisha, 16000);
  });

  it('treats Dhaka → Dhaka as inside regardless of casing', () => {
    const result = route('dhaka', ' DHAKA ', 1000);
    assert.equal(result.isDhakaToDhaka, true);
    assert.equal(result.deliveryFeePoisha, 6000);
  });

  it('compares against the rule configurable dhakaDistrict, not a literal', () => {
    const result = computeDeliveryFee({
      rule: rule({ dhakaDistrict: 'Central Dhaka' }),
      originDistrict: 'Central Dhaka',
      destinationDistrict: 'Central Dhaka',
      weightGrams: 1000,
    });
    assert.equal(result.isDhakaToDhaka, true);
    assert.equal(result.deliveryFeePoisha, 6000);
  });

  it('records the pricing rule id and version used for the quote', () => {
    const usedRule = rule({ version: 7 });
    const result = route('Dhaka', 'Chattogram', 1000);
    const withVersion = computeDeliveryFee({
      rule: usedRule,
      originDistrict: 'Dhaka',
      destinationDistrict: 'Chattogram',
      weightGrams: 1000,
    });
    assert.equal(withVersion.pricingRuleVersion, 7);
    assert.equal(withVersion.pricingRuleId, String(usedRule._id));
    assert.equal(result.pricingRuleVersion, 1);
  });
});

// ---------------------------------------------------------------------------
// Weight validation — docs/business-workflows.md §5.7 (INVALID_WEIGHT)
// ---------------------------------------------------------------------------
describe('weight validation', () => {
  const attempt = (weightGrams: number) =>
    computeDeliveryFee({
      rule: rule(),
      originDistrict: 'Dhaka',
      destinationDistrict: 'Dhaka',
      weightGrams,
    });

  it('rejects zero weight with 400 INVALID_WEIGHT', async () => {
    await expectAppError(Promise.resolve().then(() => attempt(0)), 400, 'INVALID_WEIGHT');
  });

  it('rejects negative weight with 400 INVALID_WEIGHT', async () => {
    await expectAppError(Promise.resolve().then(() => attempt(-500)), 400, 'INVALID_WEIGHT');
  });

  it('rejects fractional weight with 400 INVALID_WEIGHT', async () => {
    await expectAppError(Promise.resolve().then(() => attempt(1500.5)), 400, 'INVALID_WEIGHT');
  });

  it('rejects weight above the active rule maximum with 400 INVALID_WEIGHT', async () => {
    await expectAppError(
      Promise.resolve().then(() => attempt(30001)),
      400,
      'INVALID_WEIGHT',
    );
  });

  it('rejects invalid weight before any database access (quoteFee entry)', async () => {
    const deps = depsWith({}, []); // no branches, no rules — would 503 if reached
    await expectAppError(quote({ weightGrams: 0 }, deps), 400, 'INVALID_WEIGHT');
    await expectAppError(quote({ weightGrams: -1 }, deps), 400, 'INVALID_WEIGHT');
    await expectAppError(quote({ weightGrams: 12.5 }, deps), 400, 'INVALID_WEIGHT');
  });
});

// ---------------------------------------------------------------------------
// Branch resolution — docs/api-design.md §5.1, business-workflows §5.7
// ---------------------------------------------------------------------------
describe('quoteFee: branch validation', () => {
  const originId = new Types.ObjectId().toString();
  const destinationId = new Types.ObjectId().toString();

  it('quotes by branch IDs using the branch districts', async () => {
    const deps = depsWith(
      {
        [originId]: branch('Dhaka'),
        [destinationId]: branch('Chattogram'),
      },
      [rule()],
    );
    const result = await quote(
      { originBranchId: originId, destinationBranchId: destinationId, weightGrams: 2200 },
      deps,
    );
    assert.equal(result.origin.district, 'Dhaka');
    assert.equal(result.destination.district, 'Chattogram');
    assert.equal(result.deliveryFeePoisha, 16000);
  });

  it('rejects a missing branch with 400 BRANCH_UNAVAILABLE', async () => {
    const deps = depsWith({ [originId]: branch('Dhaka') }, [rule()]);
    await expectAppError(
      quote({ originBranchId: originId, destinationBranchId: destinationId }, deps),
      400,
      'BRANCH_UNAVAILABLE',
    );
    // Origin missing instead of destination.
    await expectAppError(
      quote(
        { originBranchId: new Types.ObjectId().toString(), destinationBranchId: destinationId },
        depsWith({ [destinationId]: branch('Dhaka') }, [rule()]),
      ),
      400,
      'BRANCH_UNAVAILABLE',
    );
  });

  it('rejects an inactive origin branch with 400 BRANCH_UNAVAILABLE', async () => {
    const deps = depsWith(
      {
        [originId]: branch('Dhaka', BRANCH_STATUSES.INACTIVE),
        [destinationId]: branch('Chattogram'),
      },
      [rule()],
    );
    await expectAppError(quote({ originBranchId: originId, destinationBranchId: destinationId }, deps), 400, 'BRANCH_UNAVAILABLE');
  });

  it('rejects an inactive destination branch with 400 BRANCH_UNAVAILABLE', async () => {
    const deps = depsWith(
      {
        [originId]: branch('Dhaka'),
        [destinationId]: branch('Chattogram', BRANCH_STATUSES.INACTIVE),
      },
      [rule()],
    );
    await expectAppError(quote({ originBranchId: originId, destinationBranchId: destinationId }, deps), 400, 'BRANCH_UNAVAILABLE');
  });

  it('rejects mixed branch/district input with 400 VALIDATION_ERROR', async () => {
    const deps = depsWith({ [originId]: branch('Dhaka') }, [rule()]);
    await expectAppError(
      quote({ originBranchId: originId, destinationDistrict: 'Chattogram' }, deps),
      400,
      'VALIDATION_ERROR',
    );
  });

  it('rejects input with no origin/destination at all', async () => {
    const deps = depsWith({}, [rule()]);
    await expectAppError(quote({}, deps), 400, 'VALIDATION_ERROR');
  });

  it('quotes by districts without touching branches', async () => {
    const deps = depsWith({}, [rule()]); // no branches available — must not be consulted
    const result = await quote(
      { originDistrict: 'Dhaka', destinationDistrict: 'Sylhet', weightGrams: 2500 },
      deps,
    );
    assert.equal(result.deliveryFeePoisha, 16000);
    assert.equal(result.isDhakaToDhaka, false);
  });
});

// ---------------------------------------------------------------------------
// Pricing rule availability — docs/database-design.md §5.7
// ---------------------------------------------------------------------------
describe('quoteFee: pricing rule availability', () => {
  const districts = { originDistrict: 'Dhaka', destinationDistrict: 'Dhaka' };

  it('fails with 503 CONFIGURATION_ERROR when no active rule exists', async () => {
    const deps = depsWith({}, []);
    await expectAppError(quote(districts, deps), 503, 'CONFIGURATION_ERROR');
  });

  it('fails with 503 CONFIGURATION_ERROR when active rules conflict', async () => {
    const deps = depsWith({}, [rule({ version: 1 }), rule({ version: 2 })]);
    await expectAppError(quote(districts, deps), 503, 'CONFIGURATION_ERROR');
  });

  it('fails with 503 CONFIGURATION_ERROR when the rule is not yet effective', async () => {
    const future = rule({ effectiveFrom: new Date(Date.now() + 24 * 60 * 60 * 1000) });
    const deps = depsWith({}, [future]);
    await expectAppError(quote(districts, deps), 503, 'CONFIGURATION_ERROR');
  });

  it('serves quotes when exactly one rule is active and effective', async () => {
    const deps = depsWith({}, [rule()]);
    const result = await quote(districts, deps);
    assert.equal(result.deliveryFeePoisha, 6000);
  });
});

// ---------------------------------------------------------------------------
// Request validation — docs/api-design.md §5.1 (Zod route boundary)
// ---------------------------------------------------------------------------
describe('fee quote request validation', () => {
  const validBranchPayload = () => ({
    originBranchId: new Types.ObjectId().toString(),
    destinationBranchId: new Types.ObjectId().toString(),
    weightGrams: 2500,
  });

  it('accepts a valid branch-ID payload', () => {
    const parsed = feeQuoteSchema.parse(validBranchPayload());
    assert.equal(parsed.weightGrams, 2500);
  });

  it('accepts a valid district payload', () => {
    const parsed = feeQuoteSchema.parse({
      originDistrict: 'Dhaka',
      destinationDistrict: 'Sylhet',
      weightGrams: 1000,
    });
    assert.equal(parsed.originDistrict, 'Dhaka');
  });

  it('rejects a missing weightGrams', () => {
    const { weightGrams: _omitted, ...rest } = validBranchPayload();
    assert.throws(() => feeQuoteSchema.parse(rest), z.ZodError);
  });

  it('rejects a non-integer weightGrams', () => {
    assert.throws(
      () => feeQuoteSchema.parse({ ...validBranchPayload(), weightGrams: 1500.5 }),
      z.ZodError,
    );
    assert.throws(
      () => feeQuoteSchema.parse({ ...validBranchPayload(), weightGrams: 'heavy' }),
      z.ZodError,
    );
  });

  it('rejects both input modes together', () => {
    assert.throws(
      () =>
        feeQuoteSchema.parse({
          ...validBranchPayload(),
          originDistrict: 'Dhaka',
          destinationDistrict: 'Sylhet',
        }),
      z.ZodError,
    );
  });

  it('rejects a single branch ID without its pair', () => {
    assert.throws(
      () => feeQuoteSchema.parse({ originBranchId: validBranchPayload().originBranchId, weightGrams: 1000 }),
      z.ZodError,
    );
  });

  it('rejects client-supplied price fields (strict schema)', () => {
    assert.throws(
      () => feeQuoteSchema.parse({ ...validBranchPayload(), deliveryFeePoisha: 1 }),
      z.ZodError,
    );
    assert.throws(
      () => feeQuoteSchema.parse({ ...validBranchPayload(), pricingRuleVersion: 1 }),
      z.ZodError,
    );
  });

  it('rejects a malformed ObjectId', () => {
    assert.throws(
      () => feeQuoteSchema.parse({ ...validBranchPayload(), originBranchId: 'not-an-id' }),
      z.ZodError,
    );
  });
});

// ---------------------------------------------------------------------------
// HTTP wiring — proves the route is registered and errors use the envelope.
// Every case fails at the Zod boundary, so no database is ever touched.
// ---------------------------------------------------------------------------
describe('POST /api/v1/public/fee-quotes', async () => {
  const { default: app } = await import('../src/app.ts');

  let server: Server;
  let baseUrl: string;

  before(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(() => {
    server.close();
  });

  const post = async (body: unknown) => {
    const response = await fetch(`${baseUrl}/api/v1/public/fee-quotes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };

  it('returns the documented 400 VALIDATION_ERROR envelope for an invalid body', async () => {
    const { status, body } = await post({
      originBranchId: new Types.ObjectId().toString(),
      destinationBranchId: new Types.ObjectId().toString(),
      weightGrams: 1500.5,
    });
    assert.equal(status, 400);
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'VALIDATION_ERROR');
    assert.ok(Array.isArray(body.error.details));
    assert.match(body.requestId, /^req_/);
  });

  it('rejects a client-supplied price at the route boundary', async () => {
    const { status, body } = await post({
      originBranchId: new Types.ObjectId().toString(),
      destinationBranchId: new Types.ObjectId().toString(),
      weightGrams: 1000,
      deliveryFeePoisha: 1,
    });
    assert.equal(status, 400);
    assert.equal(body.error.code, 'VALIDATION_ERROR');
  });

  it('rejects an unknown route shape with the same envelope (no fee computed)', async () => {
    const { status, body } = await post({ weightGrams: 1000 });
    assert.equal(status, 400);
    assert.equal(body.error.code, 'VALIDATION_ERROR');
    assert.equal(body.success, false);
  });
});
