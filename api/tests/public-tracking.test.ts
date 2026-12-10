/**
 * Public tracking projection (Stage 18 — docs/api-design.md §5.20).
 *
 * DB-free like the rest of the suite: the HTTP app runs against an
 * in-memory PublicTrackingRepo. The first test deep-equals the whole
 * response body, which is the contract privacy test from security-plan
 * §6.1/T8 — any extra field (party data, payment, notes, actor ids) fails
 * the assertion. A second string scan catches forbidden *values* even if a
 * future refactor renames keys.
 */
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it } from 'node:test';
import { Types } from 'mongoose';
import type { ParcelRecord } from '../src/modules/parcel/parcel.service.ts';
import type { PublicTrackingRepo, PublicTrackingHistoryRow } from '../src/modules/tracking/publicTracking.service.ts';

// Configure the environment before the app module is loaded; dotenv never
// overrides values that are already set, so this stays hermetic.
process.env.NODE_ENV ??= 'test';
process.env.PORT ??= '8080';
process.env.DATABASE_URL ??= 'mongodb://127.0.0.1:27017';
process.env.DATABASE_NAME ??= 'parcel-pro-test';
process.env.FRONTEND_URL ??= 'http://localhost:3000';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';
process.env.BETTER_AUTH_SECRET ??= 'test-secret-key-with-at-least-32-characters-12345';

interface ErrorEnvelope {
  success: boolean;
  error: { code: string; message: string; details?: Array<{ field: string; message: string }> };
}

describe('public tracking (Stage 18)', async () => {
  const { default: app } = await import('../src/app.ts');
  const { setPublicTrackingRepoForTesting } = await import(
    '../src/modules/tracking/publicTracking.service.ts'
  );

  let server: Server;
  let baseUrl: string;

  const ORIGIN_ID = new Types.ObjectId();
  const DESTINATION_ID = new Types.ObjectId();

  interface FakeStore {
    parcels: ParcelRecord[];
    events: PublicTrackingHistoryRow[];
    branches: Map<string, { name: string; area: string; district: string }>;
  }

  let store: FakeStore;

  const fakeRepo: PublicTrackingRepo = {
    findParcelByTrackingId: async (trackingId) =>
      store.parcels.find((parcel) => parcel.trackingId === trackingId) ?? null,
    listTimelineEvents: async (parcelId) =>
      store.events
        .map((event, index) => ({ event, index }))
        .filter(({ event }) => String((event as unknown as { parcelId?: Types.ObjectId }).parcelId) === parcelId)
        .sort(
          (a, b) =>
            a.event.occurredAt.getTime() - b.event.occurredAt.getTime() || a.index - b.index,
        )
        .map(({ event }) => event),
    findBranchLocation: async (branchId) => store.branches.get(branchId) ?? null,
  };

  /**
   * A realistic stored parcel: private columns are present on purpose so
   * the projection test proves they are dropped, not merely absent.
   */
  const seedParcel = (overrides: Partial<Record<string, unknown>> = {}): ParcelRecord =>
    ({
      _id: new Types.ObjectId(),
      trackingId: 'PP-TRACK000001',
      customerId: new Types.ObjectId(),
      clientRequestId: '11111111-2222-3333-4444-555555555555',
      originBranchId: ORIGIN_ID,
      destinationBranchId: DESTINATION_ID,
      currentBranchId: DESTINATION_ID,
      status: 'OUT_FOR_DELIVERY',
      paymentMethod: 'COD',
      paymentStatus: 'UNPAID',
      sender: {
        name: 'Private Sender',
        phone: '+8801711111111',
        addressLine: 'Secret Lane 5, House 9',
        area: 'Banani',
        district: 'Dhaka',
        division: 'Dhaka',
      },
      receiver: {
        name: 'Private Receiver',
        phone: '+8801822222222',
        addressLine: 'Hidden Flat 4B, Block C',
        area: 'Panchlaish',
        district: 'Chattogram',
        division: 'Chattogram',
      },
      category: null,
      description: 'Documents',
      deliveryInstructions: 'Call before delivery',
      weightGrams: 1500,
      declaredValuePoisha: null,
      billableWeightKg: 2,
      pricing: {
        ruleId: new Types.ObjectId(),
        ruleVersion: 1,
        originDistrict: 'Dhaka',
        destinationDistrict: 'Chattogram',
        isDhakaToDhaka: false,
        baseFeePoisha: 12000,
        extraKgFeePoisha: 2000,
        extraKg: 1,
        deliveryFeePoisha: 14000,
        currency: 'BDT',
      },
      deliveryFeePoisha: 14000,
      codProductAmountPoisha: 50000,
      totalDuePoisha: 64000,
      estimatedDeliveryDate: new Date('2026-12-05T00:00:00.000Z'),
      deliveryAttempts: 1,
      lastFailureReason: null,
      lastFailureAt: null,
      deliveredAt: null,
      cancelledAt: null,
      cancelledByUserId: null,
      cancellationReason: null,
      version: 0,
      statusUpdatedAt: new Date('2026-12-04T04:00:00.000Z'),
      createdAt: new Date('2026-12-01T06:30:00.000Z'),
      updatedAt: new Date('2026-12-04T04:00:00.000Z'),
      ...overrides,
    }) as unknown as ParcelRecord;

  const seedEvent = (
    parcelId: Types.ObjectId,
    eventType: PublicTrackingHistoryRow['eventType'],
    toStatus: PublicTrackingHistoryRow['toStatus'],
    occurredAt: string,
    branchSnapshot: PublicTrackingHistoryRow['branchSnapshot'],
  ): PublicTrackingHistoryRow =>
    ({
      parcelId,
      eventType,
      toStatus,
      occurredAt: new Date(occurredAt),
      branchSnapshot,
      // Private columns the Mongo query never selects — if the DTO mapper
      // ever regresses, these leak and the assertions below fail.
      failureReason: 'RECIPIENT_UNAVAILABLE',
      note: 'INTERNAL OPERATOR NOTE — MUST NOT LEAK',
      actorUserId: new Types.ObjectId(),
      actorRole: 'OPERATOR',
      locationText: 'INTERNAL LOCATION TEXT — MUST NOT LEAK',
      requestId: 'req-internal-123',
    }) as unknown as PublicTrackingHistoryRow;

  const trackUrl = (rawId: string) =>
    `${baseUrl}/api/v1/public/track/${encodeURIComponent(rawId)}`;

  const readTrack = async (rawId: string): Promise<{ status: number; body: unknown }> => {
    const res = await fetch(trackUrl(rawId));
    return { status: res.status, body: await res.json() };
  };

  const expectError = async (
    res: Response,
    statusCode: number,
    code: string,
  ): Promise<ErrorEnvelope> => {
    assert.equal(res.status, statusCode);
    const body = (await res.json()) as ErrorEnvelope;
    assert.equal(body.success, false);
    assert.equal(body.error.code, code);
    return body;
  };

  before(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  beforeEach(() => {
    const parcel = seedParcel();
    store = {
      parcels: [parcel],
      events: [
        seedEvent(parcel._id, 'BOOKED', 'BOOKED', '2026-12-01T06:30:00.000Z', null),
        seedEvent(
          parcel._id,
          'RECEIVED_AT_ORIGIN',
          'RECEIVED_AT_ORIGIN',
          '2026-12-02T04:00:00.000Z',
          { name: 'Dhanmondi Hub', area: 'Dhanmondi', district: 'Dhaka' },
        ),
        seedEvent(
          parcel._id,
          'RECEIVED_AT_DESTINATION',
          'RECEIVED_AT_DESTINATION',
          '2026-12-03T04:00:00.000Z',
          { name: 'Agrabad Hub', area: 'Agrabad', district: 'Chattogram' },
        ),
        seedEvent(
          parcel._id,
          'OUT_FOR_DELIVERY',
          'OUT_FOR_DELIVERY',
          '2026-12-04T04:00:00.000Z',
          { name: 'Agrabad Hub', area: 'Agrabad', district: 'Chattogram' },
        ),
      ],
      branches: new Map([
        [ORIGIN_ID.toString(), { name: 'Dhanmondi Hub', area: 'Dhanmondi', district: 'Dhaka' }],
        [
          DESTINATION_ID.toString(),
          { name: 'Agrabad Hub', area: 'Agrabad', district: 'Chattogram' },
        ],
      ]),
    };
    setPublicTrackingRepoForTesting(fakeRepo);
  });

  after(() => {
    setPublicTrackingRepoForTesting(null);
    server.close();
  });

  it('returns only allow-listed public fields, unauthenticated (exact-body privacy test)', async () => {
    // No cookie header anywhere in this file: tracking must work for
    // anonymous visitors (requirement PUB-01).
    const res = await fetch(trackUrl('PP-TRACK000001'));
    assert.equal(res.status, 200);
    assert.ok(
      (res.headers.get('cache-control') ?? '').includes('no-store'),
      'public projection must not be cacheable (security-plan §6.3)',
    );

    const body = (await res.json()) as { success: boolean; data: Record<string, unknown> };
    assert.equal(body.success, true);
    assert.deepEqual(body.data, {
      trackingId: 'PP-TRACK000001',
      status: 'OUT_FOR_DELIVERY',
      bookedAt: '2026-12-01T06:30:00.000Z',
      estimatedDeliveryDate: '2026-12-05T00:00:00.000Z',
      origin: { area: 'Dhanmondi', district: 'Dhaka' },
      destination: { area: 'Agrabad', district: 'Chattogram' },
      currentBranch: { name: 'Agrabad Hub', area: 'Agrabad', district: 'Chattogram' },
      history: [
        {
          sequence: 1,
          eventType: 'BOOKED',
          status: 'BOOKED',
          occurredAt: '2026-12-01T06:30:00.000Z',
          branch: null,
        },
        {
          sequence: 2,
          eventType: 'RECEIVED_AT_ORIGIN',
          status: 'RECEIVED_AT_ORIGIN',
          occurredAt: '2026-12-02T04:00:00.000Z',
          branch: { name: 'Dhanmondi Hub', area: 'Dhanmondi', district: 'Dhaka' },
        },
        {
          sequence: 3,
          eventType: 'RECEIVED_AT_DESTINATION',
          status: 'RECEIVED_AT_DESTINATION',
          occurredAt: '2026-12-03T04:00:00.000Z',
          branch: { name: 'Agrabad Hub', area: 'Agrabad', district: 'Chattogram' },
        },
        {
          sequence: 4,
          eventType: 'OUT_FOR_DELIVERY',
          status: 'OUT_FOR_DELIVERY',
          occurredAt: '2026-12-04T04:00:00.000Z',
          branch: { name: 'Agrabad Hub', area: 'Agrabad', district: 'Chattogram' },
        },
      ],
    });

    // Belt and braces: no forbidden value may appear anywhere in the body,
    // even serialised under a renamed key.
    const raw = JSON.stringify(body);
    for (const forbidden of [
      'Private Sender',
      'Private Receiver',
      '+8801711111111',
      '+8801822222222',
      'Secret Lane',
      'Hidden Flat',
      'INTERNAL OPERATOR NOTE',
      'INTERNAL LOCATION TEXT',
      'RECIPIENT_UNAVAILABLE',
      'req-internal-123',
      'codProductAmountPoisha',
      'deliveryFeePoisha',
      'totalDuePoisha',
      'customerId',
      'actorUserId',
      'clientRequestId',
    ]) {
      assert.ok(!raw.includes(forbidden), `public response leaked "${forbidden}"`);
    }
  });

  it('resolves lowercase and whitespace-padded Tracking IDs to the stored value', async () => {
    const { status, body } = await readTrack('  pp-track000001  ');
    assert.equal(status, 200);
    assert.deepEqual((body as { data: { trackingId: string } }).data.trackingId, 'PP-TRACK000001');
  });

  it('rejects malformed Tracking IDs with a validation error', async () => {
    for (const badId of ['abc', 'PP-1', 'PP-1 2', '$where', 'x'.repeat(100)]) {
      const res = await fetch(trackUrl(badId));
      const envelope = await expectError(res, 400, 'VALIDATION_ERROR');
      assert.equal(envelope.error.details?.[0]?.field, 'trackingId');
    }
  });

  it('returns 404 for a well-formed but unknown Tracking ID', async () => {
    const res = await fetch(trackUrl('PP-NOSUCHPARCEL'));
    const envelope = await expectError(res, 404, 'NOT_FOUND');
    assert.equal(envelope.error.message, 'Parcel not found.');
  });

  it('returns an empty history for a parcel without tracking events', async () => {
    store.events = [];
    const { status, body } = await readTrack('PP-TRACK000001');
    assert.equal(status, 200);
    assert.deepEqual((body as { data: { history: unknown[] } }).data.history, []);
  });

  it('resolves currentBranch to null when the parcel is not at a branch', async () => {
    store.parcels = [seedParcel({ currentBranchId: null, status: 'IN_TRANSIT' })];
    const { status, body } = await readTrack('PP-TRACK000001');
    assert.equal(status, 200);
    const data = (body as { data: Record<string, unknown> }).data;
    assert.equal(data.currentBranch, null);
    assert.equal(data.status, 'IN_TRANSIT');
  });

  it('surfaces repository failures as the generic error envelope', async () => {
    // A repository failure surfaces as the standard error envelope — never
    // a stack trace or raw driver error (§4: avoid exposing DB errors).
    setPublicTrackingRepoForTesting({
      ...fakeRepo,
      findParcelByTrackingId: async () => {
        throw new Error('ECONNREFUSED 127.0.0.1:27017');
      },
    });
    const failing = await fetch(trackUrl('PP-TRACK000001'));
    const envelope = await expectError(failing, 500, 'INTERNAL_ERROR');
    assert.ok(!JSON.stringify(envelope).includes('ECONNREFUSED'));
    assert.ok(!JSON.stringify(envelope).includes('stack'));
    setPublicTrackingRepoForTesting(fakeRepo);
  });

  // Must stay last: it exhausts this limiter's budget for the process.
  it('rate-limits public tracking per IP with the 429 RATE_LIMITED envelope', async () => {
    let limited: Response | null = null;
    // Test budget is 100/min (below the global 2000): loop generously so a
    // window rollover mid-loop cannot make the test flaky, but terminate.
    for (let attempt = 0; attempt < 300 && !limited; attempt += 1) {
      const res = await fetch(trackUrl('PP-TRACK000001'));
      if (res.status === 429) limited = res;
    }

    assert.ok(limited, 'public tracking must be rate-limited within its window');
    const body = await limited.json();
    assert.equal(body.success, false);
    assert.equal(body.error.code, 'RATE_LIMITED');

    const headerNames = [...limited.headers.keys()].map((name) => name.toLowerCase());
    assert.ok(
      headerNames.some((name) => name.startsWith('ratelimit')),
      'draft-8 rate-limit headers must be present',
    );

    // Still limited immediately afterwards (same window).
    const again = await fetch(trackUrl('PP-TRACK000001'));
    assert.equal(again.status, 429);
  });
});
