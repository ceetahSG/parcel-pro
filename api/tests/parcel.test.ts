import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it } from 'node:test';
import { memoryAdapter, type MemoryDB } from 'better-auth/adapters/memory';
import { Types } from 'mongoose';
import type { AuthUser } from '../src/modules/auth/auth.types.ts';
import type { ParcelStatus, UserRole } from '../src/constants/index.ts';
import type {
  BookableBranch,
  BookingRepo,
  CreateParcelInput,
  NewHistoryData,
  ParcelRecord,
  TrackingTimelineResponse,
} from '../src/modules/parcel/parcel.service.ts';
import type { PricingDeps, QuotableRule } from '../src/modules/pricing/pricing.service.ts';

// Configure the environment before the app module is loaded; dotenv never
// overrides values that are already set, so this stays hermetic.
process.env.NODE_ENV ??= 'test';
process.env.PORT ??= '8080';
process.env.DATABASE_URL ??= 'mongodb://127.0.0.1:27017';
process.env.DATABASE_NAME ??= 'parcel-pro-test';
process.env.FRONTEND_URL ??= 'http://localhost:3000';
process.env.BETTER_AUTH_URL ??= 'http://localhost:3000';
process.env.BETTER_AUTH_SECRET ??= 'test-secret-key-with-at-least-32-characters-12345';

const extractSessionCookie = (response: Response): string => {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const setCookies = headers.getSetCookie ? headers.getSetCookie() : [];
  const raw = setCookies.length > 0 ? setCookies : [response.headers.get('set-cookie') ?? ''];
  const pairs: string[] = [];

  for (const cookie of raw) {
    if (!cookie) continue;
    const [nameValue] = cookie.split(';');
    if (nameValue && nameValue.includes('=')) {
      pairs.push(nameValue.trim());
    }
  }

  return pairs.join('; ');
};

interface ErrorEnvelope {
  success: boolean;
  error: { code: string; message: string; details?: Array<{ field?: string; message: string }> };
}

/** Request body: a valid CreateParcelInput plus arbitrary extra (rejected) keys. */
type BookingBody = CreateParcelInput & { [key: string]: unknown };

describe('customer parcel booking (Stage 9)', async () => {
  const { default: app } = await import('../src/app.ts');
  const { createAuthInstance, setAuthForTesting } = await import(
    '../src/modules/auth/auth.config.ts'
  );
  const { authService } = await import('../src/modules/auth/auth.service.ts');
  const {
    createBooking,
    setBookingRepoForTesting,
    generateTrackingId,
    hashBookingRequest,
    duplicateConflictField,
    isTransactionUnsupportedError,
  } = await import('../src/modules/parcel/parcel.service.ts');
  const { TRACKING_ID_REGEX } = await import('../src/modules/parcel/parcel.model.ts');
  const { quoteFee } = await import('../src/modules/pricing/pricing.service.ts');
  const { setPaymentStoreForTesting } = await import(
    '../src/modules/payment/payment.repo.ts'
  );
  const { USER_ROLES } = await import('../src/constants/index.ts');

  let server: Server;
  let baseUrl: string;
  let memoryDb: MemoryDB;
  let fake: FakeWorld;

  // -------------------------------------------------------------------------
  // In-memory booking world (DB-free: mirrors Stage 8's PricingDeps seam)
  // -------------------------------------------------------------------------

  interface FakeWorld {
    repo: BookingRepo;
    store: {
      parcels: ParcelRecord[];
      histories: NewHistoryData[];
      trackingAttempts: string[];
    };
    rules: QuotableRule[];
    flags: { failTrackingIdOnce: boolean; raceClientRequestIdOnce: boolean };
    origin: BookableBranch;
    destination: BookableBranch;
    inactive: BookableBranch;
  }

  /**
   * Fixture rates = the documented brief values (business-workflows §5.4,
   * database-design §5.7 seeds). maxWeightGrams is a fixture only — the real
   * value is Q-04, still open.
   */
  const ruleFixture = (overrides: Partial<QuotableRule> = {}): QuotableRule => ({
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

  const createFakeWorld = (): FakeWorld => {
    const branches = new Map<string, BookableBranch>();
    const rules: QuotableRule[] = [ruleFixture()];
    const store: FakeWorld['store'] = { parcels: [], histories: [], trackingAttempts: [] };
    const flags = { failTrackingIdOnce: false, raceClientRequestIdOnce: false };

    const addBranch = (
      branchCode: string,
      name: string,
      area: string,
      district: string,
      status: string,
    ): BookableBranch => {
      const branch: BookableBranch = {
        id: new Types.ObjectId().toString(),
        branchCode,
        name,
        area,
        district,
        status,
      };
      branches.set(branch.id, branch);
      return branch;
    };

    const origin = addBranch('DAC-01', 'Dhanmondi Hub', 'Dhanmondi', 'Dhaka', 'ACTIVE');
    const destination = addBranch('CGP-01', 'Agrabad Hub', 'Agrabad', 'Chattogram', 'ACTIVE');
    const inactive = addBranch('SYL-01', 'Sylhet Hub', 'Ambarkhana', 'Sylhet', 'INACTIVE');

    // Real pricing service with fake deps: weight/rule validation, district
    // comparison and the fee formula all run for real (Stage 8 coverage).
    const pricingDeps: PricingDeps = {
      findBranchById: async (id) => {
        const branch = branches.get(id);
        return branch ? { district: branch.district, status: branch.status } : null;
      },
      findActiveRules: async () => [...rules],
    };

    const repo: BookingRepo = {
      findExistingBooking: async (customerId, clientRequestId) =>
        store.parcels.find(
          (parcel) =>
            String(parcel.customerId) === customerId &&
            parcel.clientRequestId === clientRequestId,
        ) ?? null,
      findBranchById: async (id) => branches.get(id) ?? null,
      quote: (input) => quoteFee(input, pricingDeps),
      persist: async (parcelData, historyData) => {
        store.trackingAttempts.push(parcelData.trackingId);

        if (flags.failTrackingIdOnce) {
          flags.failTrackingIdOnce = false;
          throw {
            code: 11000,
            keyValue: { trackingId: parcelData.trackingId },
            message: `E11000 duplicate key error: trackingId ${parcelData.trackingId}`,
          };
        }

        if (flags.raceClientRequestIdOnce) {
          // Simulate the concurrent request that won: its parcel exists under
          // the same idempotency key the moment our insert conflicts.
          flags.raceClientRequestIdOnce = false;
          store.parcels.push({
            ...parcelData,
            _id: new Types.ObjectId(),
            trackingId: 'PP-RACEWINNER0',
            createdAt: new Date(),
            updatedAt: new Date(),
          } as unknown as ParcelRecord);
          throw {
            code: 11000,
            keyValue: { customerId: parcelData.customerId, clientRequestId: parcelData.clientRequestId },
            message: 'E11000 duplicate key error: customerId_1_clientRequestId_1',
          };
        }

        const doc = {
          ...parcelData,
          createdAt: new Date(),
          updatedAt: new Date(),
        } as unknown as ParcelRecord;
        store.parcels.push(doc);
        store.histories.push({ ...historyData });
        return doc;
      },
      getOwnParcel: async (customerId, parcelId) =>
        store.parcels.find(
          (parcel) =>
            String(parcel._id) === parcelId && String(parcel.customerId) === customerId,
        ) ?? null,
      listOwnParcels: async (customerId, filters) => {
        const matched = store.parcels.filter(
          (parcel) =>
            String(parcel.customerId) === customerId &&
            (!filters.status || parcel.status === filters.status),
        );
        const sorted = [...matched].sort(
          (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
        );
        const offset = (filters.page - 1) * filters.limit;
        return { items: sorted.slice(offset, offset + filters.limit), total: matched.length };
      },
      countParcelsByStatus: async (customerId) => {
        const counts = new Map<string, number>();
        for (const parcel of store.parcels) {
          if (String(parcel.customerId) !== customerId) continue;
          counts.set(parcel.status, (counts.get(parcel.status) ?? 0) + 1);
        }
        return [...counts].map(([status, count]) => ({
          status: status as ParcelStatus,
          count,
        }));
      },
      listRecentParcels: async (customerId, limit) =>
        store.parcels
          .filter((parcel) => String(parcel.customerId) === customerId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, limit),
      // Same contract as Mongo: oldest first, ties resolved by insertion
      // order (Array#sort is stable), projection limited to the DTO fields.
      listTimelineEvents: async (parcelId) =>
        store.histories
          .filter((event) => String(event.parcelId) === parcelId)
          .map((event, index) => ({ event, index }))
          .sort(
            (a, b) =>
              a.event.occurredAt.getTime() - b.event.occurredAt.getTime() ||
              a.index - b.index,
          )
          .map(({ event }) => ({
            eventType: event.eventType,
            toStatus: event.toStatus,
            occurredAt: event.occurredAt,
            branchSnapshot: event.branchSnapshot,
            note: event.note,
            failureReason: event.failureReason,
          })),
    };

    return { repo, store, rules, flags, origin, destination, inactive };
  };

  let seedCounter = 0;
  const seedParcel = (
    customerId: string,
    options: { status: ParcelStatus; createdAt: Date },
  ): ParcelRecord => {
    seedCounter += 1;
    const doc = {
      _id: new Types.ObjectId(),
      trackingId: `PP-SEED${String(seedCounter).padStart(9, '0')}`,
      customerId,
      clientRequestId: randomUUID(),
      originBranchId: new Types.ObjectId(fake.origin.id),
      destinationBranchId: new Types.ObjectId(fake.destination.id),
      currentBranchId: null,
      status: options.status,
      paymentMethod: 'PREPAID',
      paymentStatus: options.status === 'DELIVERED' ? 'PAID' : 'UNPAID',
      sender: {
        name: 'Seeded Sender',
        phone: '+8801712345678',
        addressLine: 'House 1, Road 2',
        area: 'Dhanmondi',
        district: 'Dhaka',
        division: 'Dhaka',
      },
      receiver: {
        name: 'Seeded Receiver',
        phone: '+8801812345678',
        addressLine: 'Flat B, Block C',
        area: 'Agrabad',
        district: 'Chattogram',
        division: 'Chattogram',
      },
      category: null,
      description: 'Seeded parcel',
      deliveryInstructions: null,
      weightGrams: 1000,
      declaredValuePoisha: null,
      billableWeightKg: 1,
      pricing: {
        ruleId: new Types.ObjectId(),
        ruleVersion: 1,
        originDistrict: 'Dhaka',
        destinationDistrict: 'Chattogram',
        isDhakaToDhaka: false,
        baseFeePoisha: 12000,
        extraKgFeePoisha: 2000,
        extraKg: 0,
        deliveryFeePoisha: 12000,
        currency: 'BDT',
      },
      deliveryFeePoisha: 12000,
      codProductAmountPoisha: 0,
      totalDuePoisha: 12000,
      estimatedDeliveryDate: null,
      deliveryAttempts: 0,
      lastFailureReason: null,
      lastFailureAt: null,
      deliveredAt: options.status === 'DELIVERED' ? options.createdAt : null,
      cancelledAt: null,
      cancelledByUserId: null,
      cancellationReason: null,
      version: 0,
      statusUpdatedAt: options.createdAt,
      createdAt: options.createdAt,
      updatedAt: options.createdAt,
    } as unknown as ParcelRecord;
    fake.store.parcels.push(doc);
    return doc;
  };

  // -------------------------------------------------------------------------
  // Harness
  // -------------------------------------------------------------------------

  const initMemoryAuth = () => {
    const auth = createAuthInstance(null, undefined, {
      baseURL: 'http://localhost:3000',
      trustedOrigins: ['http://localhost:3000', baseUrl],
      databaseOverride: memoryAdapter(memoryDb),
    });
    setAuthForTesting(auth);
    return auth;
  };

  const signUpCustomer = async (email: string, name = 'Test Customer') => {
    const res = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, email, password: 'Password123!' }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { user: { id: string } };
    // Booking stores customerId as ObjectId — Better Auth must generate one.
    assert.ok(Types.ObjectId.isValid(body.user.id), 'test user id must be an ObjectId');
    return { cookie: extractSessionCookie(res), id: body.user.id };
  };

  const signInUser = async (email: string, password: string) => {
    const res = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(res.status, 200);
    return extractSessionCookie(res);
  };

  const provisionAndSignIn = async (
    email: string,
    role: string,
    extra: Record<string, unknown> = {},
  ) => {
    await authService.provisionUser({
      name: 'Provisioned User',
      email,
      password: 'Password123!',
      role: role as UserRole,
      ...extra,
    });
    return signInUser(email, 'Password123!');
  };

  const bookParcel = (cookie: string | null, body: unknown, idempotencyKey?: string) =>
    fetch(`${baseUrl}/api/v1/parcels`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(cookie ? { cookie } : {}),
        ...(idempotencyKey !== undefined ? { 'idempotency-key': idempotencyKey } : {}),
      },
      body: JSON.stringify(body),
    });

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

  const validBookingBody = (overrides: Record<string, unknown> = {}): BookingBody => ({
    originBranchId: fake.origin.id,
    destinationBranchId: fake.destination.id,
    sender: {
      name: 'Rahim Uddin',
      phone: '01712345678',
      addressLine: 'House 1, Road 2, Dhanmondi',
      area: 'Dhanmondi',
      district: 'Dhaka',
      division: 'Dhaka',
    },
    receiver: {
      name: 'Karim Uddin',
      phone: '01812345678',
      addressLine: 'Flat B, Agrabad',
      area: 'Agrabad',
      district: 'Chattogram',
      division: 'Chattogram',
    },
    weightGrams: 1500,
    description: 'Books and documents',
    paymentMethod: 'PREPAID',
    ...overrides,
  });

  const sessionUser = (id: string, email: string): AuthUser => ({
    id,
    name: 'Session User',
    email,
    emailVerified: true,
    image: null,
    role: USER_ROLES.CUSTOMER,
    phone: null,
    employeeId: null,
    branchId: null,
    accountStatus: 'ACTIVE',
    lastLoginAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  before(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  beforeEach(() => {
    memoryDb = { user: [], session: [], account: [], verification: [] };
    fake = createFakeWorld();
    setBookingRepoForTesting(fake.repo);
    setPaymentStoreForTesting({
      getCustomerParcel: async () => null,
      getPaymentById: async () => null,
      getPaymentByTransactionId: async () => null,
      getPaymentByIdempotencyKey: async () => null,
      getLatestPayment: async () => null,
      createAttempt: async () => {
        throw new Error('Payment attempts are not part of this test.');
      },
      setGatewaySession: async () => null,
      failInitiation: async () => {},
      isEventFinalized: async () => false,
      createEvent: async () => {
        throw new Error('Gateway callbacks are not part of this test.');
      },
      updateEvent: async () => {},
      applyGatewayOutcome: async () => {},
      getLatestPaymentSummary: async () => null,
      recordCodCollection: async () => {
        throw new Error('COD collection is not part of this test.');
      },
    });
    initMemoryAuth();
  });

  after(() => {
    setBookingRepoForTesting(null);
    setPaymentStoreForTesting(null);
    setAuthForTesting(null);
    server.close();
  });

  // -------------------------------------------------------------------------
  // POST /api/v1/parcels — booking creation
  // -------------------------------------------------------------------------

  it('books a parcel for an authenticated customer (201, documented envelope)', async () => {
    const customer = await signUpCustomer('book@parcel.test');
    const res = await bookParcel(customer.cookie, validBookingBody(), randomUUID());

    assert.equal(res.status, 201);
    const body = (await res.json()) as {
      success: boolean;
      requestId: string;
      data: Record<string, unknown>;
    };
    assert.equal(body.success, true);
    assert.equal(typeof body.requestId, 'string');

    const data = body.data;
    assert.equal(data.status, 'BOOKED');
    assert.equal(data.paymentStatus, 'UNPAID');
    assert.equal(data.paymentMethod, 'PREPAID');
    assert.match(String(data.trackingId), TRACKING_ID_REGEX);
    assert.match(String(data.trackingId), /^PP-[0-9A-F]{12}$/);
    // Server-computed fee: 1500 g → 2 billable kg, Dhaka→Chattogram
    // = outside base 12000 + 1 extra kg × 2000 (business-workflows §5.4).
    assert.equal(data.deliveryFeePoisha, 14000);
    assert.equal(data.codProductAmountPoisha, 0);
    assert.equal(data.totalDuePoisha, 14000);
    assert.equal((data.originBranch as { code: string }).code, 'DAC-01');
    assert.equal((data.destinationBranch as { code: string }).code, 'CGP-01');
    assert.equal(data.estimatedDeliveryDate, null);
    assert.equal(typeof data.createdAt, 'string');

    // No internal fields leak into the response.
    assert.equal('customerId' in data, false);
    assert.equal('clientRequestId' in data, false);
    assert.equal('pricing' in data, false);
    assert.equal('currentBranchId' in data, false);
    assert.equal('version' in data, false);

    assert.equal(fake.store.parcels.length, 1);
    assert.equal(fake.store.histories.length, 1);
  });

  it('requires a UUID Idempotency-Key header', async () => {
    const customer = await signUpCustomer('idem-missing@parcel.test');

    const missing = await bookParcel(customer.cookie, validBookingBody());
    const missingBody = await expectError(missing, 400, 'VALIDATION_ERROR');
    assert.ok(
      missingBody.error.details?.some((detail) => detail.field === 'Idempotency-Key'),
      'details must name the Idempotency-Key header',
    );

    const invalid = await bookParcel(customer.cookie, validBookingBody(), 'not-a-uuid');
    await expectError(invalid, 400, 'VALIDATION_ERROR');

    assert.equal(fake.store.parcels.length, 0);
  });

  it('replays an Idempotency-Key instead of creating a duplicate parcel', async () => {
    const customer = await signUpCustomer('idem-replay@parcel.test');
    const key = randomUUID();

    const first = await bookParcel(customer.cookie, validBookingBody(), key);
    assert.equal(first.status, 201);
    const firstBody = (await first.json()) as { data: { id: string } };

    const replay = await bookParcel(customer.cookie, validBookingBody(), key);
    assert.equal(replay.status, 200);
    const replayBody = (await replay.json()) as { data: { id: string } };
    assert.equal(replayBody.data.id, firstBody.data.id);
    assert.equal(fake.store.parcels.length, 1);

    // A fresh key books a genuinely new parcel.
    const fresh = await bookParcel(customer.cookie, validBookingBody(), randomUUID());
    assert.equal(fresh.status, 201);
    const freshBody = (await fresh.json()) as { data: { id: string } };
    assert.notEqual(freshBody.data.id, firstBody.data.id);
    assert.equal(fake.store.parcels.length, 2);
  });

  it('rejects the same Idempotency-Key carrying a different payload (409)', async () => {
    const customer = await signUpCustomer('idem-conflict@parcel.test');
    const key = randomUUID();

    const first = await bookParcel(customer.cookie, validBookingBody(), key);
    assert.equal(first.status, 201);
    const firstBody = (await first.json()) as { data: { id: string; trackingId: string } };

    // Same key, different body → not a replay, a conflict (api-design §8.1).
    const conflict = await bookParcel(
      customer.cookie,
      validBookingBody({ weightGrams: 2000 }),
      key,
    );
    const conflictBody = await expectError(conflict, 409, 'IDEMPOTENCY_CONFLICT');
    assert.ok(
      conflictBody.error.details?.some((detail) => detail.field === 'Idempotency-Key'),
      'details must name the Idempotency-Key header',
    );

    // The original booking is untouched and still the only parcel.
    assert.equal(fake.store.parcels.length, 1);
    assert.equal(fake.store.parcels[0].trackingId, firstBody.data.trackingId);

    // An identical payload still replays normally after the conflict.
    const replay = await bookParcel(customer.cookie, validBookingBody(), key);
    assert.equal(replay.status, 200);
    const replayBody = (await replay.json()) as { data: { id: string } };
    assert.equal(replayBody.data.id, firstBody.data.id);
    assert.equal(fake.store.parcels.length, 1);
  });

  it('rejects unauthenticated booking attempts', async () => {
    const res = await bookParcel(null, validBookingBody(), randomUUID());
    await expectError(res, 401, 'UNAUTHENTICATED');

    const listRes = await fetch(`${baseUrl}/api/v1/parcels`);
    await expectError(listRes, 401, 'UNAUTHENTICATED');

    assert.equal(fake.store.parcels.length, 0);
  });

  it('blocks operators and admins from the customer booking endpoints', async () => {
    const adminCookie = await provisionAndSignIn('admin-book@parcel.test', USER_ROLES.ADMIN);
    const operatorCookie = await provisionAndSignIn('operator-book@parcel.test', USER_ROLES.OPERATOR, {
      branchId: fake.origin.id,
      employeeId: 'OPR-BOOK-1',
    });

    await expectError(
      await bookParcel(adminCookie, validBookingBody(), randomUUID()),
      403,
      'FORBIDDEN',
    );
    await expectError(
      await bookParcel(operatorCookie, validBookingBody(), randomUUID()),
      403,
      'FORBIDDEN',
    );
    const listRes = await fetch(`${baseUrl}/api/v1/parcels`, {
      headers: { cookie: adminCookie },
    });
    await expectError(listRes, 403, 'FORBIDDEN');

    assert.equal(fake.store.parcels.length, 0);
  });

  // -------------------------------------------------------------------------
  // GET /api/v1/parcels/dashboard — summary + recent (Stage 18)
  // -------------------------------------------------------------------------

  const fetchDashboard = (cookie: string | null) =>
    fetch(`${baseUrl}/api/v1/parcels/dashboard`, {
      ...(cookie ? { headers: { cookie } } : {}),
    });

  interface DashboardEnvelope {
    success: boolean;
    data: {
      summary: { total: number; pending: number; inTransit: number; delivered: number };
      recent: Array<{ id: string; trackingId: string; status: string; createdAt: string }>;
    };
  }

  const readDashboard = async (cookie: string | null): Promise<DashboardEnvelope> => {
    const res = await fetchDashboard(cookie);
    assert.equal(res.status, 200);
    const body = (await res.json()) as DashboardEnvelope;
    assert.equal(body.success, true);
    return body;
  };

  it('returns an empty summary for a customer with no parcels', async () => {
    const customer = await signUpCustomer('dash-empty@parcel.test');
    const body = await readDashboard(customer.cookie);
    assert.deepEqual(body.data.summary, { total: 0, pending: 0, inTransit: 0, delivered: 0 });
    assert.deepEqual(body.data.recent, []);
  });

  it('groups statuses into the documented cards (cancelled/failed counted correctly)', async () => {
    const customer = await signUpCustomer('dash-group@parcel.test');
    const day = (n: number) => new Date(Date.UTC(2026, 11, n));
    // Pending: booked, received at origin, and a failed delivery awaiting retry.
    seedParcel(customer.id, { status: 'BOOKED', createdAt: day(1) });
    seedParcel(customer.id, { status: 'RECEIVED_AT_ORIGIN', createdAt: day(2) });
    seedParcel(customer.id, { status: 'DELIVERY_FAILED', createdAt: day(3) });
    // In transit: moving, arrived at destination, out for delivery.
    seedParcel(customer.id, { status: 'IN_TRANSIT', createdAt: day(4) });
    seedParcel(customer.id, { status: 'RECEIVED_AT_DESTINATION', createdAt: day(5) });
    seedParcel(customer.id, { status: 'OUT_FOR_DELIVERY', createdAt: day(6) });
    // Terminal: delivered counts itself; cancelled only counts in total.
    seedParcel(customer.id, { status: 'DELIVERED', createdAt: day(7) });
    seedParcel(customer.id, { status: 'CANCELLED', createdAt: day(8) });

    const body = await readDashboard(customer.cookie);
    assert.deepEqual(body.data.summary, { total: 8, pending: 3, inTransit: 3, delivered: 1 });
    // 5 of 8 fit the recent page; the newest booking heads the list.
    assert.equal(body.data.recent.length, 5);
    assert.equal(body.data.recent[0].createdAt, day(8).toISOString());
    assert.equal(body.data.recent[4].createdAt, day(4).toISOString());
  });

  it('caps recent at five bookings, newest first, without touching totals', async () => {
    const customer = await signUpCustomer('dash-recent@parcel.test');
    for (let day = 1; day <= 7; day += 1) {
      seedParcel(customer.id, {
        status: 'BOOKED',
        createdAt: new Date(Date.UTC(2026, 11, day)),
      });
    }

    const body = await readDashboard(customer.cookie);
    assert.equal(body.data.summary.total, 7);
    assert.equal(body.data.recent.length, 5);
    const dates = body.data.recent.map((row) => row.createdAt);
    assert.deepEqual(dates, [...dates].sort().reverse());
    assert.equal(dates[0], new Date(Date.UTC(2026, 11, 7)).toISOString());
    assert.equal(dates[4], new Date(Date.UTC(2026, 11, 3)).toISOString());
  });

  it("never counts or lists another customer's parcels", async () => {
    const mine = await signUpCustomer('dash-mine@parcel.test');
    const theirs = await signUpCustomer('dash-theirs@parcel.test');
    seedParcel(theirs.id, { status: 'DELIVERED', createdAt: new Date(Date.UTC(2026, 11, 5)) });
    seedParcel(theirs.id, { status: 'IN_TRANSIT', createdAt: new Date(Date.UTC(2026, 11, 6)) });
    seedParcel(mine.id, { status: 'BOOKED', createdAt: new Date(Date.UTC(2026, 11, 7)) });

    const body = await readDashboard(mine.cookie);
    assert.deepEqual(body.data.summary, { total: 1, pending: 1, inTransit: 0, delivered: 0 });
    assert.equal(body.data.recent.length, 1);
    assert.equal(body.data.recent[0].status, 'BOOKED');
  });

  it('requires a customer session for the dashboard', async () => {
    await expectError(await fetchDashboard(null), 401, 'UNAUTHENTICATED');

    const operatorCookie = await provisionAndSignIn('dash-op@parcel.test', USER_ROLES.OPERATOR, {
      branchId: fake.origin.id,
      employeeId: 'OPR-DASH-1',
    });
    await expectError(await fetchDashboard(operatorCookie), 403, 'FORBIDDEN');
  });

  it('blocks suspended customers immediately', async () => {
    const adminCookie = await provisionAndSignIn('admin-suspend@parcel.test', USER_ROLES.ADMIN);
    const customer = await signUpCustomer('suspended@parcel.test');

    // Capture the live session token before suspension deletes the row, so
    // phase 2 can resurrect the exact session the cookie still carries.
    const originalToken = memoryDb.session.find(
      (session) => session.userId === customer.id,
    )?.token as string | undefined;
    assert.equal(typeof originalToken, 'string', 'signup must create a session row');

    const suspendRes = await fetch(
      `${baseUrl}/api/v1/admin/users/${customer.id}/status`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', cookie: adminCookie },
        body: JSON.stringify({ accountStatus: 'SUSPENDED', reason: 'Stage 9 test' }),
      },
    );
    assert.equal(suspendRes.status, 200);

    // Phase 1: suspension revokes every session
    // (auth.service.revokeUserSessions → deleteUserSessions), so the next
    // request dies at session resolution with 401 — the booking never runs.
    const revoked = await bookParcel(customer.cookie, validBookingBody(), randomUUID());
    await expectError(revoked, 401, 'UNAUTHENTICATED');
    assert.equal(fake.store.parcels.length, 0);

    // Phase 2: simulate a session that survived revocation (race / stale
    // store). The account-status guard in the route chain must then refuse
    // with 403 ACCOUNT_INACTIVE and revoke again.
    memoryDb.session.push({
      id: randomUUID(),
      token: originalToken,
      userId: customer.id,
      expiresAt: new Date(Date.now() + 3_600_000),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const surviving = await bookParcel(customer.cookie, validBookingBody(), randomUUID());
    await expectError(surviving, 403, 'ACCOUNT_INACTIVE');
    assert.equal(fake.store.parcels.length, 0);
  });

  it('rejects missing and inactive branches', async () => {
    const customer = await signUpCustomer('branches@parcel.test');

    const missingOrigin = await expectError(
      await bookParcel(
        customer.cookie,
        validBookingBody({ originBranchId: new Types.ObjectId().toString() }),
        randomUUID(),
      ),
      400,
      'BRANCH_UNAVAILABLE',
    );
    assert.equal(missingOrigin.error.details?.[0]?.field, 'originBranchId');

    const inactiveDestination = await expectError(
      await bookParcel(
        customer.cookie,
        validBookingBody({ destinationBranchId: fake.inactive.id }),
        randomUUID(),
      ),
      400,
      'BRANCH_UNAVAILABLE',
    );
    assert.equal(inactiveDestination.error.details?.[0]?.field, 'destinationBranchId');

    await expectError(
      await bookParcel(
        customer.cookie,
        validBookingBody({ originBranchId: fake.inactive.id }),
        randomUUID(),
      ),
      400,
      'BRANCH_UNAVAILABLE',
    );

    assert.equal(fake.store.parcels.length, 0);
  });

  it('rejects invalid parcel information', async () => {
    const customer = await signUpCustomer('invalid@parcel.test');

    // Missing required description.
    const withoutDescription: Record<string, unknown> = { ...validBookingBody() };
    delete withoutDescription.description;
    const missingDescription = await expectError(
      await bookParcel(customer.cookie, withoutDescription, randomUUID()),
      400,
      'VALIDATION_ERROR',
    );
    assert.ok(
      missingDescription.error.details?.some((detail) => detail.field === 'description'),
      'details must name description',
    );

    // Invalid Bangladeshi phone number.
    const badPhone = await expectError(
      await bookParcel(
        customer.cookie,
        validBookingBody({
          sender: { ...validBookingBody().sender, phone: '12345' },
        }),
        randomUUID(),
      ),
      400,
      'VALIDATION_ERROR',
    );
    assert.ok(
      badPhone.error.details?.some((detail) => detail.field === 'sender.phone'),
      'details must name sender.phone',
    );

    // HTML is rejected in free-text fields (api-design §5.2).
    await expectError(
      await bookParcel(
        customer.cookie,
        validBookingBody({ description: '<script>alert(1)</script>' }),
        randomUUID(),
      ),
      400,
      'VALIDATION_ERROR',
    );

    // Weight: non-integer is a validation error; 0 and above the active
    // rule's maxWeightGrams are INVALID_WEIGHT (service-enforced, §5.1).
    await expectError(
      await bookParcel(customer.cookie, validBookingBody({ weightGrams: 1500.5 }), randomUUID()),
      400,
      'VALIDATION_ERROR',
    );
    await expectError(
      await bookParcel(customer.cookie, validBookingBody({ weightGrams: 0 }), randomUUID()),
      400,
      'INVALID_WEIGHT',
    );
    await expectError(
      await bookParcel(customer.cookie, validBookingBody({ weightGrams: 30001 }), randomUUID()),
      400,
      'INVALID_WEIGHT',
    );

    assert.equal(fake.store.parcels.length, 0);
  });

  it('refuses a client-supplied delivery charge (mass assignment of money)', async () => {
    const customer = await signUpCustomer('charge@parcel.test');

    for (const tampered of [
      { deliveryCharge: 1 },
      { deliveryFeePoisha: 999 },
      { totalDuePoisha: 0 },
    ]) {
      const res = await bookParcel(
        customer.cookie,
        validBookingBody(tampered),
        randomUUID(),
      );
      await expectError(res, 400, 'VALIDATION_ERROR');
    }

    assert.equal(fake.store.parcels.length, 0);
  });

  it('refuses a foreign customerId and server-owned status fields', async () => {
    const other = await signUpCustomer('foreign-owner@parcel.test');
    const customer = await signUpCustomer('self-owner@parcel.test');

    const res = await bookParcel(
      customer.cookie,
      validBookingBody({
        customerId: other.id,
        status: 'DELIVERED',
        parcelStatus: 'DELIVERED',
        paymentStatus: 'PAID',
        trackingId: 'PP-FORGED000000',
      }),
      randomUUID(),
    );
    await expectError(res, 400, 'VALIDATION_ERROR');
    // Nothing was created, least of all under the other customer.
    assert.equal(fake.store.parcels.length, 0);
  });

  it('applies the documented COD amount rules', async () => {
    const customer = await signUpCustomer('cod@parcel.test');

    // COD without an amount → COD_AMOUNT_REQUIRED (0 is allowed).
    await expectError(
      await bookParcel(customer.cookie, validBookingBody({ paymentMethod: 'COD' }), randomUUID()),
      400,
      'COD_AMOUNT_REQUIRED',
    );
    // Negative COD amount → INVALID_AMOUNT.
    await expectError(
      await bookParcel(
        customer.cookie,
        validBookingBody({ paymentMethod: 'COD', codProductAmountPoisha: -500 }),
        randomUUID(),
      ),
      400,
      'INVALID_AMOUNT',
    );
    // Prepaid bookings must not carry a COD amount → INVALID_AMOUNT.
    await expectError(
      await bookParcel(
        customer.cookie,
        validBookingBody({ codProductAmountPoisha: 5000 }),
        randomUUID(),
      ),
      400,
      'INVALID_AMOUNT',
    );
    assert.equal(fake.store.parcels.length, 0);

    // Valid COD booking: total due = delivery fee + COD amount.
    const res = await bookParcel(
      customer.cookie,
      validBookingBody({ paymentMethod: 'COD', codProductAmountPoisha: 50000 }),
      randomUUID(),
    );
    assert.equal(res.status, 201);
    const body = (await res.json()) as { data: { codProductAmountPoisha: number; totalDuePoisha: number } };
    assert.equal(body.data.codProductAmountPoisha, 50000);
    assert.equal(body.data.totalDuePoisha, 64000);
    assert.equal(fake.store.parcels.length, 1);
  });

  it('returns 503 CONFIGURATION_ERROR when no active pricing rule exists', async () => {
    const customer = await signUpCustomer('no-rule@parcel.test');
    fake.rules.length = 0;

    await expectError(
      await bookParcel(customer.cookie, validBookingBody(), randomUUID()),
      503,
      'CONFIGURATION_ERROR',
    );
    assert.equal(fake.store.parcels.length, 0);
  });

  it('regenerates the Tracking ID on a duplicate-key collision', async () => {
    const customer = await signUpCustomer('dup-tracking@parcel.test');
    fake.flags.failTrackingIdOnce = true;

    const res = await bookParcel(customer.cookie, validBookingBody(), randomUUID());
    assert.equal(res.status, 201);

    assert.equal(fake.store.trackingAttempts.length, 2);
    assert.notEqual(fake.store.trackingAttempts[0], fake.store.trackingAttempts[1]);
    assert.match(fake.store.trackingAttempts[1], TRACKING_ID_REGEX);
    assert.equal(fake.store.parcels.length, 1);
    assert.equal(fake.store.parcels[0].trackingId, fake.store.trackingAttempts[1]);
  });

  it('returns the concurrent winner on an idempotency-key collision', async () => {
    const customer = await signUpCustomer('dup-idem@parcel.test');
    fake.flags.raceClientRequestIdOnce = true;

    const res = await bookParcel(customer.cookie, validBookingBody(), randomUUID());
    assert.equal(res.status, 200);
    const body = (await res.json()) as { data: { trackingId: string } };
    assert.equal(body.data.trackingId, 'PP-RACEWINNER0');
    // Only the winner exists — the conflicting insert never landed.
    assert.equal(fake.store.parcels.length, 1);
  });

  // -------------------------------------------------------------------------
  // GET /api/v1/parcels — own-parcel list
  // -------------------------------------------------------------------------

  it('paginates own parcels newest-first with correct meta', async () => {
    const customerA = await signUpCustomer('list-a@parcel.test');
    const customerB = await signUpCustomer('list-b@parcel.test');
    const base = new Date('2026-11-01T00:00:00Z').getTime();

    const seedsA = [
      seedParcel(customerA.id, { status: 'BOOKED', createdAt: new Date(base + 1_000) }),
      seedParcel(customerA.id, { status: 'BOOKED', createdAt: new Date(base + 2_000) }),
      seedParcel(customerA.id, { status: 'DELIVERED', createdAt: new Date(base + 3_000) }),
      seedParcel(customerA.id, { status: 'BOOKED', createdAt: new Date(base + 4_000) }),
      seedParcel(customerA.id, { status: 'DELIVERED', createdAt: new Date(base + 5_000) }),
    ];
    const seedsB = [
      seedParcel(customerB.id, { status: 'BOOKED', createdAt: new Date(base + 6_000) }),
      seedParcel(customerB.id, { status: 'DELIVERED', createdAt: new Date(base + 7_000) }),
    ];
    const foreignIds = new Set(seedsB.map((parcel) => parcel.trackingId));

    const page1Res = await fetch(`${baseUrl}/api/v1/parcels?limit=2&page=1`, {
      headers: { cookie: customerA.cookie },
    });
    assert.equal(page1Res.status, 200);
    const page1 = (await page1Res.json()) as {
      data: Array<{ trackingId: string }>;
      meta: { page: number; limit: number; total: number; totalPages: number };
    };
    assert.equal(page1.data.length, 2);
    assert.deepEqual(page1.meta, { page: 1, limit: 2, total: 5, totalPages: 3 });
    // Newest first.
    assert.equal(page1.data[0].trackingId, seedsA[4].trackingId);
    assert.ok(page1.data.every((row) => !foreignIds.has(row.trackingId)));

    const page2 = (await (
      await fetch(`${baseUrl}/api/v1/parcels?limit=2&page=2`, {
        headers: { cookie: customerA.cookie },
      })
    ).json()) as { data: Array<{ trackingId: string }>; meta: { page: number } };
    assert.equal(page2.data.length, 2);
    assert.equal(page2.meta.page, 2);

    const page3 = (await (
      await fetch(`${baseUrl}/api/v1/parcels?limit=2&page=3`, {
        headers: { cookie: customerA.cookie },
      })
    ).json()) as { data: Array<{ trackingId: string }> };
    assert.equal(page3.data.length, 1);

    // Defaults: page 1, limit 20.
    const defaults = (await (
      await fetch(`${baseUrl}/api/v1/parcels`, { headers: { cookie: customerA.cookie } })
    ).json()) as { data: unknown[]; meta: { page: number; limit: number; total: number } };
    assert.equal(defaults.data.length, 5);
    assert.deepEqual(defaults.meta, { page: 1, limit: 20, total: 5, totalPages: 1 });
  });

  it('filters own parcels by status and never lists foreign parcels', async () => {
    const customerA = await signUpCustomer('filter-a@parcel.test');
    const customerB = await signUpCustomer('filter-b@parcel.test');
    const base = new Date('2026-11-01T00:00:00Z').getTime();

    seedParcel(customerA.id, { status: 'BOOKED', createdAt: new Date(base + 1_000) });
    seedParcel(customerA.id, { status: 'BOOKED', createdAt: new Date(base + 2_000) });
    const deliveredA = seedParcel(customerA.id, {
      status: 'DELIVERED',
      createdAt: new Date(base + 3_000),
    });
    const deliveredB = seedParcel(customerB.id, {
      status: 'DELIVERED',
      createdAt: new Date(base + 4_000),
    });

    const res = await fetch(`${baseUrl}/api/v1/parcels?status=DELIVERED`, {
      headers: { cookie: customerA.cookie },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      data: Array<{ status: string; trackingId: string }>;
      meta: { total: number };
    };
    assert.equal(body.meta.total, 1);
    assert.ok(body.data.every((row) => row.status === 'DELIVERED'));
    assert.equal(body.data[0].trackingId, deliveredA.trackingId);
    assert.notEqual(body.data[0].trackingId, deliveredB.trackingId);
  });

  it('rejects invalid list query parameters', async () => {
    const customer = await signUpCustomer('query@parcel.test');
    const cookie = { cookie: customer.cookie };

    for (const query of [
      'status=NOT_A_STATUS',
      'page=0',
      'page=abc',
      'limit=0',
      'limit=101',
      // Documented but deferred (§5.3): rejected loudly, never silently ignored.
      'search=rahim',
      'unknown=1',
    ]) {
      const res = await fetch(`${baseUrl}/api/v1/parcels?${query}`, { headers: cookie });
      await expectError(res, 400, 'VALIDATION_ERROR');
    }
  });

  // -------------------------------------------------------------------------
  // GET /api/v1/parcels/:id — own-parcel detail
  // -------------------------------------------------------------------------

  it('returns the owner full parcel detail without internal fields', async () => {
    const customer = await signUpCustomer('detail@parcel.test');
    const bookRes = await bookParcel(customer.cookie, validBookingBody(), randomUUID());
    assert.equal(bookRes.status, 201);
    const bookBody = (await bookRes.json()) as { data: { id: string; trackingId: string } };

    const res = await fetch(`${baseUrl}/api/v1/parcels/${bookBody.data.id}`, {
      headers: { cookie: customer.cookie },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { success: boolean; data: Record<string, unknown> };
    assert.equal(body.success, true);
    const detail = body.data;

    assert.equal(detail.id, bookBody.data.id);
    assert.equal(detail.trackingId, bookBody.data.trackingId);
    assert.equal(detail.status, 'BOOKED');
    assert.equal(detail.paymentStatus, 'UNPAID');
    assert.equal((detail.sender as { name: string }).name, 'Rahim Uddin');
    // Phone normalised at the validation boundary.
    assert.equal((detail.sender as { phone: string }).phone, '+8801712345678');
    assert.equal((detail.receiver as { district: string }).district, 'Chattogram');
    assert.equal(detail.weightGrams, 1500);
    assert.equal(detail.billableWeightKg, 2);
    assert.equal(detail.deliveryFeePoisha, 14000);
    assert.equal(detail.totalDuePoisha, 14000);
    assert.equal(detail.category, null);
    assert.equal(detail.deliveryInstructions, null);
    assert.equal(detail.declaredValuePoisha, null);
    assert.equal(detail.currentBranchId, null);
    assert.equal(detail.version, 0);

    const pricing = detail.pricing as { ruleId: string; ruleVersion: number };
    assert.equal(typeof pricing.ruleId, 'string');
    assert.equal(pricing.ruleId, String(fake.rules[0]._id));
    assert.equal(pricing.ruleVersion, 1);
    assert.equal((detail.originBranch as { code: string } | null)?.code, 'DAC-01');
    assert.equal((detail.destinationBranch as { code: string } | null)?.code, 'CGP-01');

    // Internal bookkeeping never leaves the API.
    assert.equal('clientRequestId' in detail, false);
    assert.equal('customerId' in detail, false);
    assert.equal('cancelledByUserId' in detail, false);
    assert.equal('createdAt' in detail, true);
  });

  it('never exposes another customer parcel (404, not 403)', async () => {
    const owner = await signUpCustomer('owner@parcel.test');
    const stranger = await signUpCustomer('stranger@parcel.test');
    const bookRes = await bookParcel(owner.cookie, validBookingBody(), randomUUID());
    const bookBody = (await bookRes.json()) as { data: { id: string } };

    const res = await fetch(`${baseUrl}/api/v1/parcels/${bookBody.data.id}`, {
      headers: { cookie: stranger.cookie },
    });
    // Indistinguishable from missing: no existence leak across customers.
    await expectError(res, 404, 'NOT_FOUND');

    // Malformed and unknown ids.
    await expectError(
      await fetch(`${baseUrl}/api/v1/parcels/not-an-id`, { headers: { cookie: stranger.cookie } }),
      400,
      'VALIDATION_ERROR',
    );
    await expectError(
      await fetch(`${baseUrl}/api/v1/parcels/${new Types.ObjectId().toString()}`, {
        headers: { cookie: stranger.cookie },
      }),
      404,
      'NOT_FOUND',
    );
    await expectError(
      await fetch(`${baseUrl}/api/v1/parcels/${bookBody.data.id}`),
      401,
      'UNAUTHENTICATED',
    );
  });

  // -------------------------------------------------------------------------
  // Tracking timeline (Stage 11)
  // -------------------------------------------------------------------------

  it('returns the owner timeline oldest-first with customer-safe fields', async () => {
    const customer = await signUpCustomer('timeline@parcel.test');
    const bookRes = await bookParcel(customer.cookie, validBookingBody(), randomUUID());
    const bookBody = (await bookRes.json()) as { data: { id: string; trackingId: string } };
    const parcel = fake.store.parcels[0];

    // Stage 9 already wrote the BOOKED row; add two later events so the
    // timeline has multiple entries (BOOKED → IN_TRANSIT → DELIVERY_FAILED).
    // Times are anchored to the real BOOKED timestamp so ordering is stable.
    const bookedAt = fake.store.histories[0].occurredAt;
    fake.store.histories.push(
      {
        parcelId: parcel._id,
        eventType: 'DISPATCHED',
        fromStatus: 'BOOKED',
        toStatus: 'IN_TRANSIT',
        branchId: new Types.ObjectId(fake.origin.id),
        fromBranchId: new Types.ObjectId(fake.origin.id),
        toBranchId: null,
        branchSnapshot: { name: 'Dhanmondi Hub', area: 'Dhanmondi', district: 'Dhaka' },
        locationText: 'private operational text',
        actorUserId: new Types.ObjectId(),
        actorRole: 'OPERATOR',
        failureReason: null,
        // Internal operational note: must never reach the customer.
        note: 'Internal ops note — must not be exposed',
        attemptNo: null,
        occurredAt: new Date(bookedAt.getTime() + 60_000),
        requestId: 'req-timeline-1',
      },
      {
        parcelId: parcel._id,
        eventType: 'DELIVERY_FAILED',
        fromStatus: 'OUT_FOR_DELIVERY',
        toStatus: 'DELIVERY_FAILED',
        branchId: new Types.ObjectId(fake.origin.id),
        fromBranchId: new Types.ObjectId(fake.origin.id),
        toBranchId: null,
        branchSnapshot: null,
        locationText: null,
        actorUserId: null,
        actorRole: 'SYSTEM',
        failureReason: 'WRONG_ADDRESS',
        note: null,
        attemptNo: 1,
        occurredAt: new Date(bookedAt.getTime() + 120_000),
        requestId: null,
      },
    );
    parcel.status = 'DELIVERY_FAILED';

    const res = await fetch(`${baseUrl}/api/v1/parcels/${bookBody.data.id}/tracking`, {
      headers: { cookie: customer.cookie },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { success: boolean; data: TrackingTimelineResponse };
    assert.equal(body.success, true);
    assert.equal(body.data.parcelId, bookBody.data.id);
    assert.equal(body.data.trackingId, bookBody.data.trackingId);
    assert.equal(body.data.status, 'DELIVERY_FAILED');

    const items = body.data.items;
    assert.equal(items.length, 3);
    assert.deepEqual(
      items.map((event) => event.status),
      ['BOOKED', 'IN_TRANSIT', 'DELIVERY_FAILED'],
    );
    assert.deepEqual(items.map((event) => event.sequence), [1, 2, 3]);
    assert.deepEqual(
      items.map((event) => event.eventType),
      ['BOOKED', 'DISPATCHED', 'DELIVERY_FAILED'],
    );

    // UTC ISO instants, strictly ascending (the client renders Asia/Dhaka).
    const times = items.map((event) => Date.parse(event.occurredAt));
    assert.deepEqual(times, [...times].sort((a, b) => a - b));
    assert.ok(Number.isFinite(times[0]));
    assert.equal(items[0].occurredAt.slice(-1), 'Z');
    assert.equal(items[0].branch, null, 'BOOKED happens before drop-off');
    assert.equal(items[0].failureReason, null);
    assert.equal(items[1].branch?.name, 'Dhanmondi Hub');
    assert.equal(items[1].branch?.district, 'Dhaka');
    assert.equal(items[1].failureReason, null);
    assert.equal(items[2].branch, null);
    assert.equal(items[2].failureReason, 'WRONG_ADDRESS');

    // Owner-scoped projection: no actor identity, roles, request IDs, the
    // private locationText or internal notes ever leave the API
    // (docs/api-design.md §5.4: "no internal notes or locationText").
    const event = items[1] as unknown as Record<string, unknown>;
    for (const forbidden of [
      'actorUserId',
      'actorRole',
      'requestId',
      'locationText',
      'note',
      'notes',
      'branchId',
      'fromStatus',
      'attemptNo',
    ]) {
      assert.equal(forbidden in event, false, `${forbidden} must never be returned`);
    }
    assert.equal('customerId' in body.data, false);
    assert.equal('clientRequestId' in body.data, false);
  });

  it('returns an empty timeline when the parcel has no history rows', async () => {
    const customer = await signUpCustomer('no-history@parcel.test');
    const bookRes = await bookParcel(customer.cookie, validBookingBody(), randomUUID());
    const bookBody = (await bookRes.json()) as { data: { id: string } };

    // Data-integrity edge: the UI must handle a parcel with zero events
    // without inventing any (docs/api-design.md §3.3).
    fake.store.histories = [];

    const res = await fetch(`${baseUrl}/api/v1/parcels/${bookBody.data.id}/tracking`, {
      headers: { cookie: customer.cookie },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { data: TrackingTimelineResponse };
    assert.deepEqual(body.data.items, []);
    assert.equal(body.data.status, 'BOOKED');
    assert.equal(body.data.trackingId.length > 0, true);
  });

  it('never exposes a foreign, malformed or unauthenticated timeline', async () => {
    const owner = await signUpCustomer('timeline-owner@parcel.test');
    const stranger = await signUpCustomer('timeline-stranger@parcel.test');
    const bookRes = await bookParcel(owner.cookie, validBookingBody(), randomUUID());
    const bookBody = (await bookRes.json()) as { data: { id: string } };
    const timelineUrl = `${baseUrl}/api/v1/parcels/${bookBody.data.id}/tracking`;

    // Another customer's parcel: 404, indistinguishable from missing.
    await expectError(
      await fetch(timelineUrl, { headers: { cookie: stranger.cookie } }),
      404,
      'NOT_FOUND',
    );
    // No session at all.
    await expectError(await fetch(timelineUrl), 401, 'UNAUTHENTICATED');
    // Non-customer roles are rejected before any data access.
    const adminCookie = await provisionAndSignIn('timeline-admin@parcel.test', USER_ROLES.ADMIN);
    await expectError(
      await fetch(timelineUrl, { headers: { cookie: adminCookie } }),
      403,
      'FORBIDDEN',
    );
    // Malformed id fails validation; unknown id is a 404.
    await expectError(
      await fetch(`${baseUrl}/api/v1/parcels/not-an-id/tracking`, {
        headers: { cookie: owner.cookie },
      }),
      400,
      'VALIDATION_ERROR',
    );
    await expectError(
      await fetch(`${baseUrl}/api/v1/parcels/${new Types.ObjectId().toString()}/tracking`, {
        headers: { cookie: owner.cookie },
      }),
      404,
      'NOT_FOUND',
    );

    // The owner still gets theirs.
    const ownerRes = await fetch(timelineUrl, { headers: { cookie: owner.cookie } });
    assert.equal(ownerRes.status, 200);
  });

  // -------------------------------------------------------------------------
  // Service-level: data integrity, concurrency, pure helpers
  // -------------------------------------------------------------------------

  it('creates the parcel and its BOOKED history row consistently', async () => {
    const customer = await signUpCustomer('integrity@parcel.test');
    const key = randomUUID();

    const outcome = await createBooking(
      validBookingBody(),
      {
        user: sessionUser(customer.id, 'integrity@parcel.test'),
        clientRequestId: key,
        requestId: 'req-integrity-1',
      },
      fake.repo,
    );

    assert.equal(outcome.created, true);
    assert.equal(fake.store.parcels.length, 1);
    assert.equal(fake.store.histories.length, 1);

    const parcel = fake.store.parcels[0];
    const history = fake.store.histories[0];

    // Parcel initial state (api-design §5.2, database-design §5.3).
    assert.equal(String(parcel.customerId), customer.id);
    assert.equal(parcel.clientRequestId, key);
    assert.equal(parcel.status, 'BOOKED');
    assert.equal(parcel.paymentStatus, 'UNPAID');
    assert.equal(parcel.currentBranchId, null);
    assert.equal(parcel.version, 0);
    assert.equal(parcel.weightGrams, 1500);
    assert.equal(parcel.billableWeightKg, 2);
    assert.equal(parcel.deliveryFeePoisha, 14000);
    assert.equal(parcel.codProductAmountPoisha, 0);
    assert.equal(parcel.totalDuePoisha, 14000);
    assert.equal(String(parcel.pricing.ruleId), String(fake.rules[0]._id));
    assert.equal(parcel.pricing.ruleVersion, 1);
    assert.equal(parcel.pricing.currency, 'BDT');
    assert.match(parcel.trackingId, TRACKING_ID_REGEX);
    assert.ok(Types.ObjectId.isValid(parcel.trackingId) === false);

    // History row matches the parcel it describes.
    assert.equal(String(history.parcelId), String(parcel._id));
    assert.equal(history.eventType, 'BOOKED');
    assert.equal(history.fromStatus, null);
    assert.equal(history.toStatus, 'BOOKED');
    assert.equal(history.branchId, null);
    assert.equal(String(history.actorUserId), customer.id);
    assert.equal(history.actorRole, 'CUSTOMER');
    assert.equal(history.requestId, 'req-integrity-1');

    // The response reports exactly what was stored.
    assert.equal(outcome.response.id, String(parcel._id));
    assert.equal(outcome.response.trackingId, parcel.trackingId);
    assert.equal(outcome.response.totalDuePoisha, parcel.totalDuePoisha);
  });

  it('derives customerId from the session even when called directly', async () => {
    const owner = await signUpCustomer('session-owner@parcel.test');
    const stranger = await signUpCustomer('session-stranger@parcel.test');

    const outcome = await createBooking(
      validBookingBody(),
      {
        // The session owner is authoritative; the input type carries no
        // customerId at all (mass assignment is impossible by construction).
        user: sessionUser(owner.id, 'session-owner@parcel.test'),
        clientRequestId: randomUUID(),
        requestId: 'req-session-1',
      },
      fake.repo,
    );

    assert.equal(outcome.created, true);
    assert.equal(String(fake.store.parcels[0].customerId), owner.id);
    assert.notEqual(String(fake.store.parcels[0].customerId), stranger.id);
  });

  it('fingerprints booking payloads canonically (key order irrelevant)', () => {
    assert.equal(hashBookingRequest({ a: 1, b: { c: 2, d: 3 } }), hashBookingRequest({ b: { d: 3, c: 2 }, a: 1 }));
    assert.notEqual(hashBookingRequest({ weightGrams: 1000 }), hashBookingRequest({ weightGrams: 2000 }));
    // Absent and undefined keys hash identically (JSON drops undefined).
    assert.equal(hashBookingRequest({ a: 1, b: undefined }), hashBookingRequest({ a: 1 }));
    // null is meaningful and must not collapse into "absent".
    assert.notEqual(hashBookingRequest({ a: 1, b: null }), hashBookingRequest({ a: 1 }));
  });

  it('classifies duplicate-key errors by the constraint that fired', () => {
    assert.equal(
      duplicateConflictField({ code: 11000, keyValue: { trackingId: 'PP-X' } }),
      'trackingId',
    );
    assert.equal(
      duplicateConflictField({
        code: 11000,
        keyValue: { customerId: 'a', clientRequestId: 'b' },
      }),
      'clientRequestId',
    );
    assert.equal(
      duplicateConflictField({
        code: 11000,
        message: 'E11000 duplicate key error collection: parcels index: clientRequestId_1',
      }),
      'clientRequestId',
    );
    assert.equal(
      duplicateConflictField({ code: 11000, message: 'dup key: { trackingId: "PP-X" }' }),
      'trackingId',
    );
    assert.equal(duplicateConflictField({ code: 11000 }), null);
    assert.equal(duplicateConflictField({ code: 121 }), null);
    assert.equal(duplicateConflictField(new Error('plain failure')), null);
    assert.equal(duplicateConflictField(null), null);
  });

  it('detects only transaction-unsupported errors, never duplicates', () => {
    assert.equal(isTransactionUnsupportedError({ code: 20 }), true);
    assert.equal(
      isTransactionUnsupportedError({
        message: 'Transaction numbers are only allowed on a replica set member or mongos',
      }),
      true,
    );
    assert.equal(
      isTransactionUnsupportedError({ message: 'Transactions are not supported on this server' }),
      true,
    );
    assert.equal(
      isTransactionUnsupportedError({ code: 11000, message: 'E11000 duplicate key' }),
      false,
    );
    assert.equal(isTransactionUnsupportedError({ code: 121 }), false);
    assert.equal(isTransactionUnsupportedError(null), false);
  });

  it('generates unique uppercase Tracking IDs matching the schema pattern', () => {
    const ids = new Set(Array.from({ length: 50 }, () => generateTrackingId()));
    assert.equal(ids.size, 50);
    for (const id of ids) {
      assert.match(id, TRACKING_ID_REGEX);
      assert.ok(id.length >= 6 && id.length <= 64, `unexpected length for ${id}`);
    }
  });
});
