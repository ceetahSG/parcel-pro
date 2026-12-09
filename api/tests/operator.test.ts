import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import { memoryAdapter, type MemoryDB } from 'better-auth/adapters/memory';
import { Types } from 'mongoose';
import type { UserRole } from '../src/constants/index.ts';
import type {
  OperatorBranchRecord,
  OperatorEventInput,
  OperatorListParams,
  OperatorParcelFilter,
  OperatorParcelRecord,
  OperatorParcelRow,
  OperatorPeriod,
  OperatorRepo,
  OperatorTransitionInput,
  OperatorTransitionOutcome,
} from '../src/modules/operator/operator.repo.ts';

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
  error: { code: string; message: string; details?: Array<{ field: string; message: string }> };
  requestId?: string;
}

interface Actor {
  cookie: string;
  userId: string;
}

interface StoredHistory {
  id: string;
  parcelId: string;
  event: OperatorEventInput;
}

interface FakePayment {
  branchId: string;
  kind: string;
  status: string;
  amountPoisha: number;
  paidAt: Date;
}

interface FakeWorld {
  branches: Map<string, OperatorBranchRecord>;
  parcels: OperatorParcelRecord[];
  histories: StoredHistory[];
  payments: FakePayment[];
  repo: OperatorRepo;
  origin: OperatorBranchRecord;
  destination: OperatorBranchRecord;
  third: OperatorBranchRecord;
  inactive: OperatorBranchRecord;
  sameBranch: OperatorBranchRecord;
}

describe('operator dashboard & branch parcel management (Stage 12)', async () => {
  const { default: app } = await import('../src/app.ts');
  const { createAuthInstance, setAuthForTesting } = await import(
    '../src/modules/auth/auth.config.ts'
  );
  const { authService } = await import('../src/modules/auth/auth.service.ts');
  const { setOperatorRepoForTesting } = await import(
    '../src/modules/operator/operator.service.ts'
  );
  const { Branch } = await import('../src/modules/branch/branch.model.ts');
  const { USER_ROLES } = await import('../src/constants/index.ts');

  let server: Server;
  let baseUrl: string;
  let memoryDb: MemoryDB;
  let world: FakeWorld;
  let seedCounter = 0;

  // -------------------------------------------------------------------------
  // In-memory operator world (DB-free: mirrors Stage 9's BookingRepo seam)
  // -------------------------------------------------------------------------

  const matchesFilter = (parcel: OperatorParcelRecord, filter: OperatorParcelFilter): boolean => {
    const branchValue =
      filter.field === 'originBranchId'
        ? parcel.originBranchId
        : filter.field === 'destinationBranchId'
          ? parcel.destinationBranchId
          : parcel.currentBranchId;
    if (branchValue !== filter.branchId) return false;
    if (filter.status === undefined) return true;
    return Array.isArray(filter.status)
      ? filter.status.includes(parcel.status)
      : parcel.status === filter.status;
  };

  const createWorld = (): FakeWorld => {
    const branches = new Map<string, OperatorBranchRecord>();
    const parcels: OperatorParcelRecord[] = [];
    const histories: StoredHistory[] = [];
    const payments: FakePayment[] = [];

    const addBranch = (
      branchCode: string,
      name: string,
      area: string,
      district: string,
      status = 'ACTIVE',
    ): OperatorBranchRecord => {
      const branch: OperatorBranchRecord = {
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

    const origin = addBranch('DAC-01', 'Dhanmondi Hub', 'Dhanmondi', 'Dhaka');
    const destination = addBranch('CGP-01', 'Agrabad Hub', 'Agrabad', 'Chattogram');
    const third = addBranch('SYL-01', 'Ambarkhana Hub', 'Ambarkhana', 'Sylhet');
    const inactive = addBranch('JHL-01', 'Jashore Hub', 'Jashore', 'Jashore', 'INACTIVE');
    // Same-branch parcel route (§5.10: origin = destination).
    const sameBranch = addBranch('DAC-02', 'Motijheel Counter', 'Motijheel', 'Dhaka');

    const branchRef = (id: string) => {
      const branch = branches.get(id);
      return branch
        ? { id: branch.id, code: branch.branchCode, name: branch.name, district: branch.district }
        : null;
    };

    const toRow = (parcel: OperatorParcelRecord): OperatorParcelRow => ({
      ...parcel,
      origin: branchRef(parcel.originBranchId),
      destination: branchRef(parcel.destinationBranchId),
    });

    const scopeValue = (
      parcel: OperatorParcelRecord,
      field: OperatorTransitionInput['scope']['field'],
    ) =>
      field === 'originBranchId'
        ? parcel.originBranchId
        : field === 'destinationBranchId'
          ? parcel.destinationBranchId
          : parcel.currentBranchId;

    const repo: OperatorRepo = {
      getBranch: async (branchId) => branches.get(branchId) ?? null,

      getScopedParcel: async (branchId, parcelId) => {
        const parcel = parcels.find((item) => item.id === parcelId);
        if (!parcel) return null;
        const connected =
          parcel.originBranchId === branchId ||
          parcel.destinationBranchId === branchId ||
          parcel.currentBranchId === branchId;
        return connected ? toRow(parcel) : null;
      },

      listParcels: async (params: OperatorListParams) => {
        let items = parcels.filter((parcel) => matchesFilter(parcel, params.filter));
        if (params.search) {
          const needle = params.search.toLowerCase();
          items = items.filter((parcel) => parcel.trackingId.toLowerCase().includes(needle));
        }
        items = [...items].sort((a, b) => {
          const left = params.sortField === 'trackingId' ? a.trackingId : a.createdAt.getTime();
          const right = params.sortField === 'trackingId' ? b.trackingId : b.createdAt.getTime();
          if (left === right) return 0;
          return (left < right ? -1 : 1) * params.sortDirection;
        });
        const total = items.length;
        const start = (params.page - 1) * params.limit;
        return { items: items.slice(start, start + params.limit).map(toRow), total };
      },

      countParcels: async (filter) =>
        parcels.filter((parcel) => matchesFilter(parcel, filter)).length,

      sumCodCollected: async (branchId, period: OperatorPeriod) =>
        payments
          .filter(
            (payment) =>
              payment.branchId === branchId &&
              payment.kind === 'COD' &&
              payment.status === 'PAID' &&
              payment.paidAt >= period.from &&
              payment.paidAt <= period.to,
          )
          .reduce((sum, payment) => sum + payment.amountPoisha, 0),

      // Conditional update semantics (business-workflows §14): the status
      // check and the write happen in one synchronous block, so concurrent
      // calls interleave exactly like Mongo's findOneAndUpdate — the first
      // one wins, the other classifies as conflict/invalid.
      applyTransition: async (input: OperatorTransitionInput): Promise<OperatorTransitionOutcome> => {
        const parcel = parcels.find((item) => item.id === input.parcelId);
        if (
          !parcel ||
          parcel.status !== input.fromStatus ||
          scopeValue(parcel, input.scope.field) !== input.scope.branchId ||
          (input.scope.paymentStatus !== undefined &&
            parcel.paymentStatus !== input.scope.paymentStatus)
        ) {
          if (parcel && parcel.status === input.toStatus) return { outcome: 'conflict' };
          return { outcome: 'invalid' };
        }

        parcel.status = input.toStatus;
        parcel.statusUpdatedAt = input.event.occurredAt;
        for (const [key, value] of Object.entries(input.set)) {
          (parcel as unknown as Record<string, unknown>)[key] = value;
        }

        const id = randomUUID();
        histories.push({ id, parcelId: parcel.id, event: { ...input.event } });
        return {
          outcome: 'updated',
          event: {
            id,
            eventType: input.event.eventType,
            fromStatus: input.event.fromStatus,
            toStatus: input.event.toStatus,
            occurredAt: input.event.occurredAt,
            attemptNo: input.event.attemptNo,
            failureReason: input.event.failureReason,
          },
        };
      },
    };

    return {
      branches,
      parcels,
      histories,
      payments,
      repo,
      origin,
      destination,
      third,
      inactive,
      sameBranch,
    };
  };

  const seedParcel = (overrides: Partial<OperatorParcelRecord> = {}): OperatorParcelRecord => {
    seedCounter += 1;
    const parcel: OperatorParcelRecord = {
      id: new Types.ObjectId().toString(),
      trackingId: `PP${String(seedCounter).padStart(12, '0')}`,
      status: 'BOOKED',
      originBranchId: world.origin.id,
      destinationBranchId: world.destination.id,
      currentBranchId: null,
      paymentStatus: 'UNPAID',
      weightGrams: 1500,
      paymentMethod: 'PREPAID',
      codProductAmountPoisha: 0,
      totalDuePoisha: 12000,
      deliveryAttempts: 0,
      lastFailureReason: null,
      lastFailureAt: null,
      deliveredAt: null,
      statusUpdatedAt: new Date('2026-11-01T06:00:00.000Z'),
      createdAt: new Date('2026-11-01T06:00:00.000Z'),
      ...overrides,
    };
    world.parcels.push(parcel);
    return parcel;
  };

  const historiesFor = (parcelId: string): StoredHistory[] =>
    world.histories.filter((entry) => entry.parcelId === parcelId);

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

  const signIn = async (email: string): Promise<Actor> => {
    const res = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Origin: 'http://localhost:3000' },
      body: JSON.stringify({ email, password: 'Password123!' }),
    });
    assert.equal(res.status, 200, await res.clone().text());
    const body = (await res.json()) as { user: { id: string } };
    return { cookie: extractSessionCookie(res), userId: body.user.id };
  };

  const provisionAndSignIn = async (
    email: string,
    role: UserRole,
    extra: Record<string, unknown> = {},
  ): Promise<Actor> => {
    await authService.provisionUser({
      name: 'Stage 12 User',
      email,
      password: 'Password123!',
      role,
      ...extra,
    });
    return signIn(email);
  };

  const operatorActor = (
    email: string,
    branchId: string | null,
    employeeId: string,
  ): Promise<Actor> =>
    provisionAndSignIn(email, USER_ROLES.OPERATOR, {
      ...(branchId ? { branchId } : {}),
      employeeId,
    });

  const originOperator = (label: string): Promise<Actor> =>
    operatorActor(`origin-${label}@parcel.test`, world.origin.id, `OPR-O-${label}`);
  const destinationOperator = (label: string): Promise<Actor> =>
    operatorActor(`dest-${label}@parcel.test`, world.destination.id, `OPR-D-${label}`);

  const opFetch = (
    actor: Actor,
    path: string,
    init: { method?: string; body?: unknown } = {},
  ): Promise<Response> =>
    fetch(`${baseUrl}/api/v1/operator${path}`, {
      method: init.method ?? 'GET',
      headers: {
        ...(init.method === 'POST' ? { 'content-type': 'application/json' } : {}),
        cookie: actor.cookie,
      },
      ...(init.method === 'POST' ? { body: JSON.stringify(init.body ?? {}) } : {}),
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

  const expectOpError = async (
    actor: Actor,
    path: string,
    statusCode: number,
    code: string,
    body?: unknown,
  ): Promise<ErrorEnvelope> =>
    expectError(await opFetch(actor, path, { method: 'POST', body }), statusCode, code);

  const getJson = async <T>(actor: Actor, path: string): Promise<{ status: number; body: T }> => {
    const res = await opFetch(actor, path);
    return { status: res.status, body: (await res.json()) as T };
  };

  interface DashboardEnvelope {
    success: boolean;
    data: {
      branch: { id: string; code: string; name: string };
      counts: {
        awaitingReception: number;
        atBranchNow: number;
        incoming: number;
        readyToSend: number;
        outForDelivery: number;
        delivered: number;
        failed: number;
        codCollectedPoisha: number;
      };
      period: { from: string; to: string; timezone: string };
    };
  }

  interface ListEnvelope {
    success: boolean;
    data: Array<{
      id: string;
      trackingId: string;
      status: string;
      weightGrams: number;
      deliveryAttempts: number;
      lastFailureReason: string | null;
      origin: { id: string; code: string; name: string } | null;
      destination: { id: string; code: string; name: string } | null;
      availableActions: string[];
      [key: string]: unknown;
    }>;
    meta?: { page: number; limit: number; total: number; totalPages: number };
  }

  interface ActionEnvelope {
    success: boolean;
    data: {
      parcel: { id: string; trackingId: string; status: string };
      event: {
        id: string;
        eventType: string;
        fromStatus: string | null;
        toStatus: string;
        occurredAt: string;
        attemptNo: number | null;
        failureReason: string | null;
      };
    };
  }

  const listTrackingIds = (envelope: ListEnvelope): string[] =>
    envelope.data.map((item) => item.trackingId);

  const runAction = async (
    actor: Actor,
    path: string,
    body: unknown = {},
  ): Promise<{ status: number; body: ActionEnvelope }> => {
    const res = await opFetch(actor, path, { method: 'POST', body });
    return { status: res.status, body: (await res.json()) as ActionEnvelope };
  };

  before(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;

    // `requireOperatorBranchScope` reads the branch fresh from the DB
    // (security-plan T25). The in-memory world owns the branch fixtures, so
    // the model lookup is redirected there — same trick as auth.test.ts.
    mock.method(Branch, 'findById', (id: unknown) => ({
      lean: async () => {
        const branch = world.branches.get(String(id));
        if (!branch) return null;
        return {
          _id: branch.id,
          branchCode: branch.branchCode,
          name: branch.name,
          area: branch.area,
          district: branch.district,
          status: branch.status,
        };
      },
    }));
  });

  beforeEach(() => {
    memoryDb = { user: [], session: [], account: [], verification: [] };
    seedCounter = 0;
    world = createWorld();
    setOperatorRepoForTesting(world.repo);
    initMemoryAuth();
  });

  after(() => {
    setOperatorRepoForTesting(null);
    setAuthForTesting(null);
    mock.restoreAll();
    server.close();
  });

  // -------------------------------------------------------------------------
  // Authentication, RBAC and branch availability
  // -------------------------------------------------------------------------

  it('requires authentication on every operator endpoint', async () => {
    const parcel = seedParcel();

    await expectError(await fetch(`${baseUrl}/api/v1/operator/dashboard`), 401, 'UNAUTHENTICATED');
    await expectError(await fetch(`${baseUrl}/api/v1/operator/parcels`), 401, 'UNAUTHENTICATED');
    await expectError(
      await fetch(`${baseUrl}/api/v1/operator/parcels/${parcel.id}/receive-origin`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      }),
      401,
      'UNAUTHENTICATED',
    );
  });

  it('blocks customers and admins from operator endpoints', async () => {
    const customer = await provisionAndSignIn('cust-rbac@parcel.test', USER_ROLES.CUSTOMER);
    const admin = await provisionAndSignIn('admin-rbac@parcel.test', USER_ROLES.ADMIN);
    const parcel = seedParcel();

    for (const actor of [customer, admin]) {
      await expectError(await opFetch(actor, '/dashboard'), 403, 'FORBIDDEN');
      await expectError(await opFetch(actor, '/parcels'), 403, 'FORBIDDEN');
      await expectOpError(actor, `/parcels/${parcel.id}/receive-origin`, 403, 'FORBIDDEN');
    }
    assert.equal(parcel.status, 'BOOKED');
    assert.equal(historiesFor(parcel.id).length, 0);
  });

  it('rejects operators without an assigned branch', async () => {
    // `provisionUser` refuses to create branch-less operators (auth.service),
    // so one is provisioned and then cleared to model a legacy account whose
    // branch assignment was removed.
    const email = 'nobranch@parcel.test';
    await authService.provisionUser({
      name: 'Stage 12 User',
      email,
      password: 'Password123!',
      role: USER_ROLES.OPERATOR,
      branchId: world.origin.id,
      employeeId: 'OPR-NB-1',
    });
    const record = memoryDb.user.find((user) => (user as { email?: string }).email === email);
    assert.ok(record, 'provisioned operator must exist in the memory adapter');
    (record as { branchId?: string | null }).branchId = null;
    const operator = await signIn(email);

    const error = await expectError(await opFetch(operator, '/dashboard'), 403, 'BRANCH_UNAVAILABLE');
    assert.match(error.error.message, /not assigned to an active branch/i);
    await expectError(await opFetch(operator, '/parcels'), 403, 'BRANCH_UNAVAILABLE');
  });

  it('rejects operators whose assigned branch is inactive', async () => {
    const operator = await operatorActor(
      'inactive-branch@parcel.test',
      world.inactive.id,
      'OPR-INACT-1',
    );

    await expectError(await opFetch(operator, '/dashboard'), 403, 'BRANCH_UNAVAILABLE');
    await expectError(await opFetch(operator, '/parcels'), 403, 'BRANCH_UNAVAILABLE');
  });

  // -------------------------------------------------------------------------
  // Dashboard (§5.8 + business-workflows §13.2)
  // -------------------------------------------------------------------------

  it('returns branch-scoped dashboard counts and COD for the period', async () => {
    const operator = await originOperator('dash');

    // Awaiting reception: BOOKED at this origin (Stage 12 receive queue).
    seedParcel();
    // At branch now: REO (origin), RECD (origin), DELIVERY_FAILED (origin).
    seedParcel({ status: 'RECEIVED_AT_ORIGIN', currentBranchId: world.origin.id });
    seedParcel({
      status: 'RECEIVED_AT_DESTINATION',
      destinationBranchId: world.origin.id,
      currentBranchId: world.origin.id,
    });
    seedParcel({
      status: 'DELIVERY_FAILED',
      destinationBranchId: world.origin.id,
      currentBranchId: world.origin.id,
      lastFailureReason: 'PHONE_UNREACHABLE',
      deliveryAttempts: 1,
    });
    // Incoming: IN_TRANSIT bound for this branch.
    seedParcel({
      status: 'IN_TRANSIT',
      originBranchId: world.third.id,
      destinationBranchId: world.origin.id,
      currentBranchId: null,
    });
    // Out for delivery at this branch (same-branch parcel).
    seedParcel({
      status: 'OUT_FOR_DELIVERY',
      originBranchId: world.origin.id,
      destinationBranchId: world.origin.id,
      currentBranchId: world.origin.id,
    });
    // Delivered to this branch.
    seedParcel({
      status: 'DELIVERED',
      originBranchId: world.third.id,
      destinationBranchId: world.origin.id,
      currentBranchId: world.origin.id,
    });
    // Foreign branch noise — must not appear in any count.
    seedParcel({
      status: 'RECEIVED_AT_ORIGIN',
      originBranchId: world.third.id,
      destinationBranchId: world.third.id,
      currentBranchId: world.third.id,
    });

    world.payments.push(
      {
        branchId: world.origin.id,
        kind: 'COD',
        status: 'PAID',
        amountPoisha: 50_000,
        paidAt: new Date(),
      },
      // Out of range (2020) — excluded.
      {
        branchId: world.origin.id,
        kind: 'COD',
        status: 'PAID',
        amountPoisha: 999,
        paidAt: new Date('2020-01-01T00:00:00.000Z'),
      },
      // Other branch — excluded.
      {
        branchId: world.destination.id,
        kind: 'COD',
        status: 'PAID',
        amountPoisha: 777,
        paidAt: new Date(),
      },
      // Not a COD payment — excluded.
      {
        branchId: world.origin.id,
        kind: 'PREPAID',
        status: 'PAID',
        amountPoisha: 555,
        paidAt: new Date(),
      },
    );

    const { status, body } = await getJson<DashboardEnvelope>(operator, '/dashboard');
    assert.equal(status, 200);
    assert.equal(body.data.branch.code, 'DAC-01');
    assert.equal(body.data.branch.name, 'Dhanmondi Hub');
    assert.deepEqual(body.data.counts, {
      awaitingReception: 1,
      atBranchNow: 3,
      incoming: 1,
      readyToSend: 1,
      outForDelivery: 1,
      delivered: 1,
      failed: 1,
      codCollectedPoisha: 50_000,
    });
    assert.equal(body.data.period.timezone, 'Asia/Dhaka');
    const today = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
    assert.equal(body.data.period.from, today);
    assert.equal(body.data.period.to, today);
  });

  it('accepts an explicit date range and rejects invalid ranges', async () => {
    const operator = await originOperator('range');

    const ok = await getJson<DashboardEnvelope>(
      operator,
      '/dashboard?from=2026-12-01&to=2026-12-05',
    );
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.period.from, '2026-12-01');
    assert.equal(ok.body.data.period.to, '2026-12-05');

    await expectError(
      await opFetch(operator, '/dashboard?from=2026-02-30'),
      400,
      'VALIDATION_ERROR',
    );
    await expectError(await opFetch(operator, '/dashboard?from=nonsense'), 400, 'VALIDATION_ERROR');
    await expectError(
      await opFetch(operator, '/dashboard?from=2026-12-05&to=2026-12-01'),
      400,
      'VALIDATION_ERROR',
    );
  });

  // -------------------------------------------------------------------------
  // Parcel lists (§5.9 + §13.2 views)
  // -------------------------------------------------------------------------

  /** Seeds the full fixture set for the origin operator's views. */
  const seedViewFixtures = () => {
    const booked = seedParcel({ trackingId: 'PPAAAA0000001' });
    const ready = seedParcel({
      trackingId: 'PPAAAA0000002',
      status: 'RECEIVED_AT_ORIGIN',
      currentBranchId: world.origin.id,
    });
    const transit = seedParcel({ trackingId: 'PPAAAA0000003', status: 'IN_TRANSIT' });
    const incoming = seedParcel({
      trackingId: 'PPAAAA0000004',
      status: 'IN_TRANSIT',
      originBranchId: world.third.id,
      destinationBranchId: world.origin.id,
      currentBranchId: null,
    });
    const out = seedParcel({
      trackingId: 'PPAAAA0000005',
      status: 'OUT_FOR_DELIVERY',
      destinationBranchId: world.origin.id,
      currentBranchId: world.origin.id,
    });
    const failed = seedParcel({
      trackingId: 'PPAAAA0000006',
      status: 'DELIVERY_FAILED',
      destinationBranchId: world.origin.id,
      currentBranchId: world.origin.id,
      lastFailureReason: 'WRONG_ADDRESS',
      deliveryAttempts: 1,
    });
    const receivedHere = seedParcel({
      trackingId: 'PPAAAA0000007',
      status: 'RECEIVED_AT_DESTINATION',
      originBranchId: world.third.id,
      destinationBranchId: world.origin.id,
      currentBranchId: world.origin.id,
    });
    const foreign = seedParcel({
      trackingId: 'PPZZZZ0000008',
      status: 'RECEIVED_AT_ORIGIN',
      originBranchId: world.third.id,
      destinationBranchId: world.third.id,
      currentBranchId: world.third.id,
    });
    return { booked, ready, transit, incoming, out, failed, receivedHere, foreign };
  };

  const ALL_VIEWS = [
    'at_branch',
    'incoming',
    'booked_here',
    'destined_here',
    'awaiting_reception',
    'out_for_delivery',
    'failed',
  ];

  it('serves each documented view with only branch-connected parcels', async () => {
    const operator = await originOperator('views');
    const fixtures = seedViewFixtures();

    const view = async (name: string): Promise<string[]> => {
      const { status, body } = await getJson<ListEnvelope>(operator, `/parcels?view=${name}`);
      assert.equal(status, 200);
      return listTrackingIds(body);
    };

    assert.deepEqual(await view('awaiting_reception'), [fixtures.booked.trackingId]);
    assert.deepEqual(
      (await view('at_branch')).sort(),
      [
        fixtures.ready.trackingId,
        fixtures.failed.trackingId,
        fixtures.receivedHere.trackingId,
      ].sort(),
    );
    assert.deepEqual(await view('incoming'), [fixtures.incoming.trackingId]);
    assert.deepEqual(await view('out_for_delivery'), [fixtures.out.trackingId]);
    assert.deepEqual(await view('failed'), [fixtures.failed.trackingId]);
    assert.deepEqual(
      (await view('booked_here')).sort(),
      [
        fixtures.booked.trackingId,
        fixtures.ready.trackingId,
        fixtures.transit.trackingId,
        fixtures.out.trackingId,
        fixtures.failed.trackingId,
      ].sort(),
    );
    assert.deepEqual(
      (await view('destined_here')).sort(),
      [
        fixtures.incoming.trackingId,
        fixtures.out.trackingId,
        fixtures.failed.trackingId,
        fixtures.receivedHere.trackingId,
      ].sort(),
    );

    // The foreign (third-branch) parcel never appears in any view, and the
    // origin operator cannot act on it (404, security-plan §5.3).
    for (const name of ALL_VIEWS) {
      const ids = await view(name);
      assert.ok(!ids.includes(fixtures.foreign.trackingId), `${name} leaked a foreign parcel`);
    }
    await expectOpError(
      operator,
      `/parcels/${fixtures.foreign.id}/receive-origin`,
      404,
      'NOT_FOUND',
    );
  });

  it('rejects unknown views and supports search, status filter and pagination', async () => {
    const operator = await originOperator('query');
    seedParcel({ trackingId: 'PPSEARCH0001' });
    seedParcel({ trackingId: 'PPSEARCH0002', status: 'IN_TRANSIT' });
    seedParcel({
      trackingId: 'PPSEARCH0003',
      status: 'RECEIVED_AT_ORIGIN',
      currentBranchId: world.origin.id,
    });
    for (let index = 0; index < 4; index += 1) {
      seedParcel({ trackingId: `PPFILLER000${index}` });
    }

    await expectError(await opFetch(operator, '/parcels?view=teleport'), 400, 'VALIDATION_ERROR');
    await expectError(await opFetch(operator, '/parcels?page=0'), 400, 'VALIDATION_ERROR');
    await expectError(await opFetch(operator, '/parcels?limit=500'), 400, 'VALIDATION_ERROR');
    // Literal, case-insensitive tracking-ID search (scoped by the view).
    const search = await getJson<ListEnvelope>(
      operator,
      '/parcels?view=booked_here&search=ppsearch0001',
    );
    assert.equal(search.status, 200);
    assert.deepEqual(listTrackingIds(search.body), ['PPSEARCH0001']);

    // Status refinement on top of the view (§13.2 "can filter").
    const filtered = await getJson<ListEnvelope>(
      operator,
      '/parcels?view=booked_here&status=IN_TRANSIT',
    );
    assert.deepEqual(listTrackingIds(filtered.body), ['PPSEARCH0002']);

    // Pagination metadata (7 parcels in the booked_here view).
    const page2 = await getJson<ListEnvelope>(operator, '/parcels?view=booked_here&limit=2&page=2');
    assert.equal(page2.status, 200);
    assert.equal(page2.body.data.length, 2);
    assert.deepEqual(page2.body.meta, { page: 2, limit: 2, total: 7, totalPages: 4 });

    // Sorting.
    const sorted = await getJson<ListEnvelope>(
      operator,
      '/parcels?view=booked_here&sort=trackingId:asc&limit=50',
    );
    const ids = listTrackingIds(sorted.body);
    assert.deepEqual(ids, [...ids].sort());
  });

  it('exposes display fields and server-computed action eligibility only', async () => {
    const operator = await originOperator('eligibility');
    const ready = seedParcel({ status: 'RECEIVED_AT_ORIGIN', currentBranchId: world.origin.id });
    const foreignReady = seedParcel({
      status: 'RECEIVED_AT_ORIGIN',
      originBranchId: world.third.id,
      destinationBranchId: world.third.id,
      currentBranchId: world.third.id,
    });

    const { body } = await getJson<ListEnvelope>(operator, '/parcels?view=booked_here');
    const item = body.data.find((row) => row.id === ready.id);
    assert.ok(item);
    assert.equal(item.status, 'RECEIVED_AT_ORIGIN');
    assert.equal(item.weightGrams, 1500);
    assert.equal(item.origin?.code, 'DAC-01');
    assert.equal(item.destination?.code, 'CGP-01');
    assert.equal(typeof item.createdAt, 'string');
    // Only the actions this operator may run right now (§5.10 preconditions).
    assert.deepEqual(item.availableActions, ['dispatch']);
    // No staff identity or private note fields ever leave the API.
    const raw = JSON.stringify(body);
    assert.ok(!raw.includes('actorUserId'));
    assert.ok(!raw.includes('employeeId'));
    assert.ok(!raw.includes('Stage 12 User'));
    assert.ok(!listTrackingIds(body).includes(foreignReady.trackingId));
  });

  // -------------------------------------------------------------------------
  // Transitions (business-workflows §3/§9/§10)
  // -------------------------------------------------------------------------

  it('runs the happy-path receive → dispatch → receive → out-for-delivery chain', async () => {
    const originOp = await originOperator('chain-o');
    const destinationOp = await destinationOperator('chain-d');
    const parcel = seedParcel();

    // 1. Receive at origin: BOOKED → RECEIVED_AT_ORIGIN.
    const receive = await runAction(originOp, `/parcels/${parcel.id}/receive-origin`, {
      note: 'Counter checked the box',
    });
    assert.equal(receive.status, 200);
    assert.equal(receive.body.data.parcel.status, 'RECEIVED_AT_ORIGIN');
    assert.equal(receive.body.data.event.eventType, 'RECEIVED_AT_ORIGIN');
    assert.equal(receive.body.data.event.fromStatus, 'BOOKED');
    assert.equal(parcel.currentBranchId, world.origin.id);

    const receiveHistory = historiesFor(parcel.id);
    assert.equal(receiveHistory.length, 1);
    assert.equal(receiveHistory[0].event.actorRole, 'OPERATOR');
    assert.equal(receiveHistory[0].event.actorUserId, originOp.userId);
    assert.equal(receiveHistory[0].event.branchId, world.origin.id);
    assert.equal(receiveHistory[0].event.note, 'Counter checked the box');
    assert.equal(receiveHistory[0].event.branchSnapshot?.name, 'Dhanmondi Hub');
    // The private note and actor never appear in the response payload.
    const receiveRaw = JSON.stringify(receive.body);
    assert.ok(!receiveRaw.includes('Counter checked the box'));
    assert.ok(!receiveRaw.includes('actorUserId'));

    // 2. Dispatch: RECEIVED_AT_ORIGIN → IN_TRANSIT (origin operator).
    const dispatch = await runAction(originOp, `/parcels/${parcel.id}/dispatch`);
    assert.equal(dispatch.status, 200);
    assert.equal(dispatch.body.data.parcel.status, 'IN_TRANSIT');
    assert.equal(dispatch.body.data.event.eventType, 'DISPATCHED');
    assert.equal(parcel.currentBranchId, null);

    const dispatchHistory = historiesFor(parcel.id).at(-1);
    assert.ok(dispatchHistory);
    assert.equal(dispatchHistory.event.eventType, 'DISPATCHED');
    assert.equal(dispatchHistory.event.fromBranchId, world.origin.id);
    assert.equal(dispatchHistory.event.toBranchId, world.destination.id);

    // 3. Receive at destination: IN_TRANSIT → RECEIVED_AT_DESTINATION.
    const atDestination = await runAction(
      destinationOp,
      `/parcels/${parcel.id}/receive-destination`,
    );
    assert.equal(atDestination.status, 200);
    assert.equal(atDestination.body.data.parcel.status, 'RECEIVED_AT_DESTINATION');
    assert.equal(parcel.currentBranchId, world.destination.id);

    // 4. Out for delivery: RECEIVED_AT_DESTINATION → OUT_FOR_DELIVERY.
    const outForDelivery = await runAction(destinationOp, `/parcels/${parcel.id}/out-for-delivery`);
    assert.equal(outForDelivery.status, 200);
    assert.equal(outForDelivery.body.data.parcel.status, 'OUT_FOR_DELIVERY');
    assert.equal(parcel.currentBranchId, world.destination.id);

    // One history row per transition, in order, all by the acting operator.
    const events = historiesFor(parcel.id);
    assert.deepEqual(
      events.map((entry) => entry.event.eventType),
      ['RECEIVED_AT_ORIGIN', 'DISPATCHED', 'RECEIVED_AT_DESTINATION', 'OUT_FOR_DELIVERY'],
    );
    assert.equal(events.at(-1)?.event.actorUserId, destinationOp.userId);
  });

  it('records a failed delivery with reason, attempt count and destination retention', async () => {
    const destinationOp = await destinationOperator('fail');
    const parcel = seedParcel({
      status: 'OUT_FOR_DELIVERY',
      currentBranchId: world.destination.id,
    });

    const res = await runAction(destinationOp, `/parcels/${parcel.id}/fail`, {
      reason: 'PHONE_UNREACHABLE',
      note: 'Called three times; no answer.',
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.parcel.status, 'DELIVERY_FAILED');
    assert.equal(res.body.data.event.eventType, 'DELIVERY_FAILED');
    assert.equal(res.body.data.event.failureReason, 'PHONE_UNREACHABLE');
    assert.equal(res.body.data.event.attemptNo, 1);

    // Parcel stays at the destination branch (§10.1) with the attempt counted.
    assert.equal(parcel.currentBranchId, world.destination.id);
    assert.equal(parcel.deliveryAttempts, 1);
    assert.equal(parcel.lastFailureReason, 'PHONE_UNREACHABLE');
    assert.ok(parcel.lastFailureAt instanceof Date);

    const history = historiesFor(parcel.id).at(-1);
    assert.equal(history?.event.failureReason, 'PHONE_UNREACHABLE');
    assert.equal(history?.event.attemptNo, 1);
    assert.equal(history?.event.note, 'Called three times; no answer.');
    assert.ok(!JSON.stringify(res.body).includes('Called three times'));
  });

  it('requires payment before delivery and records successful delivery history', async () => {
    const destinationOp = await destinationOperator('deliver-payment');
    const unpaid = seedParcel({
      status: 'OUT_FOR_DELIVERY',
      currentBranchId: world.destination.id,
    });
    await expectOpError(
      destinationOp,
      `/parcels/${unpaid.id}/deliver`,
      409,
      'INVALID_STATE_TRANSITION',
    );

    const paid = seedParcel({
      status: 'OUT_FOR_DELIVERY',
      currentBranchId: world.destination.id,
      paymentStatus: 'PAID',
    });
    const delivered = await runAction(destinationOp, `/parcels/${paid.id}/deliver`);
    assert.equal(delivered.status, 200);
    assert.equal(delivered.body.data.parcel.status, 'DELIVERED');
    assert.ok(paid.deliveredAt instanceof Date);
    assert.equal(historiesFor(paid.id).at(-1)?.event.eventType, 'DELIVERED');
  });

  it('schedules a retry from DELIVERY_FAILED without inflating the attempt counter', async () => {
    const destinationOp = await destinationOperator('retry');
    const parcel = seedParcel({
      status: 'DELIVERY_FAILED',
      currentBranchId: world.destination.id,
      lastFailureReason: 'PHONE_UNREACHABLE',
      lastFailureAt: new Date('2026-11-02T06:00:00.000Z'),
      deliveryAttempts: 1,
    });

    const res = await runAction(destinationOp, `/parcels/${parcel.id}/retry`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.parcel.status, 'OUT_FOR_DELIVERY');
    assert.equal(res.body.data.event.eventType, 'RETRY_SCHEDULED');
    // The counter grows only on failure (database-design §5.3).
    assert.equal(parcel.deliveryAttempts, 1);
    assert.equal(parcel.currentBranchId, world.destination.id);

    const history = historiesFor(parcel.id).at(-1);
    assert.equal(history?.event.eventType, 'RETRY_SCHEDULED');
    assert.equal(history?.event.attemptNo, 2);
  });

  it('sends a same-branch parcel straight from origin to out-for-delivery', async () => {
    const operator = await operatorActor(
      'same-branch@parcel.test',
      world.sameBranch.id,
      'OPR-SB-1',
    );
    const parcel = seedParcel({
      status: 'RECEIVED_AT_ORIGIN',
      originBranchId: world.sameBranch.id,
      destinationBranchId: world.sameBranch.id,
      currentBranchId: world.sameBranch.id,
    });

    // Dispatch is documented only for origin != destination (§5.10).
    await expectOpError(operator, `/parcels/${parcel.id}/dispatch`, 409, 'INVALID_STATE_TRANSITION');

    const res = await runAction(operator, `/parcels/${parcel.id}/out-for-delivery`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.parcel.status, 'OUT_FOR_DELIVERY');
    assert.equal(parcel.currentBranchId, world.sameBranch.id);
  });

  // -------------------------------------------------------------------------
  // Invalid, duplicate and racing transitions
  // -------------------------------------------------------------------------

  it('rejects transitions whose status or branch precondition does not hold', async () => {
    const originOp = await originOperator('invalid-o');
    const destinationOp = await destinationOperator('invalid-d');

    const booked = seedParcel();
    const inTransit = seedParcel({ status: 'IN_TRANSIT' });
    const atDestination = seedParcel({
      status: 'RECEIVED_AT_DESTINATION',
      currentBranchId: world.destination.id,
    });
    const outForDelivery = seedParcel({
      status: 'OUT_FOR_DELIVERY',
      currentBranchId: world.destination.id,
    });

    // Wrong status for the action.
    await expectOpError(originOp, `/parcels/${booked.id}/dispatch`, 409, 'INVALID_STATE_TRANSITION');
    await expectOpError(
      originOp,
      `/parcels/${booked.id}/receive-destination`,
      409,
      'INVALID_STATE_TRANSITION',
    );
    await expectOpError(
      destinationOp,
      `/parcels/${inTransit.id}/fail`,
      409,
      'INVALID_STATE_TRANSITION',
      { reason: 'PHONE_UNREACHABLE' },
    );
    await expectOpError(
      destinationOp,
      `/parcels/${atDestination.id}/retry`,
      409,
      'INVALID_STATE_TRANSITION',
    );
    await expectOpError(
      originOp,
      `/parcels/${outForDelivery.id}/receive-origin`,
      409,
      'INVALID_STATE_TRANSITION',
    );

    // Wrong branch for an action on a *connected* parcel → 409 (the operator
    // can already see it in their scoped lists), never a silent success.
    await expectOpError(
      destinationOp,
      `/parcels/${booked.id}/receive-origin`,
      409,
      'INVALID_STATE_TRANSITION',
    );
    await expectOpError(
      originOp,
      `/parcels/${inTransit.id}/receive-destination`,
      409,
      'INVALID_STATE_TRANSITION',
    );

    // Nothing was written.
    assert.equal(historiesFor(booked.id).length, 0);
    assert.equal(historiesFor(inTransit.id).length, 0);
    assert.equal(booked.status, 'BOOKED');
    assert.equal(inTransit.status, 'IN_TRANSIT');
    assert.equal(atDestination.status, 'RECEIVED_AT_DESTINATION');
    assert.equal(outForDelivery.status, 'OUT_FOR_DELIVERY');
  });

  const postReceive = async (actor: Actor, parcelId: string): Promise<number> => {
    const res = await opFetch(actor, `/parcels/${parcelId}/receive-origin`, { method: 'POST' });
    return res.status;
  };

  it('rejects duplicate transitions with 409 and writes history exactly once', async () => {
    const operator = await originOperator('duplicate');
    const parcel = seedParcel();

    const first = await postReceive(operator, parcel.id);
    assert.equal(first, 200);

    await expectOpError(
      operator,
      `/parcels/${parcel.id}/receive-origin`,
      409,
      'INVALID_STATE_TRANSITION',
    );

    assert.equal(parcel.status, 'RECEIVED_AT_ORIGIN');
    assert.equal(historiesFor(parcel.id).length, 1);
  });

  it('lets exactly one of two concurrent receive-origin requests win', async () => {
    const operator = await originOperator('race');
    const parcel = seedParcel();

    const [first, second] = await Promise.all([
      opFetch(operator, `/parcels/${parcel.id}/receive-origin`, { method: 'POST' }),
      opFetch(operator, `/parcels/${parcel.id}/receive-origin`, { method: 'POST' }),
    ]);

    const statuses = [first.status, second.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409]);

    const loser = first.status === 409 ? first : second;
    const body = (await loser.json()) as ErrorEnvelope;
    assert.ok(
      ['INVALID_STATE_TRANSITION', 'CONFLICT'].includes(body.error.code),
      `unexpected race error code ${body.error.code}`,
    );

    // The winner's write is the only one: one status change, one history row.
    assert.equal(parcel.status, 'RECEIVED_AT_ORIGIN');
    assert.equal(historiesFor(parcel.id).length, 1);
  });

  it('requires a valid failure reason on the fail action', async () => {
    const operator = await destinationOperator('reason');
    const parcel = seedParcel({
      status: 'OUT_FOR_DELIVERY',
      currentBranchId: world.destination.id,
    });

    await expectOpError(operator, `/parcels/${parcel.id}/fail`, 400, 'VALIDATION_ERROR', {});
    await expectOpError(
      operator,
      `/parcels/${parcel.id}/fail`,
      400,
      'VALIDATION_ERROR',
      { reason: 'NOT_A_REAL_REASON' },
    );
    // Undocumented keys are rejected outright (security-plan T22).
    await expectOpError(
      operator,
      `/parcels/${parcel.id}/fail`,
      400,
      'VALIDATION_ERROR',
      { reason: 'PHONE_UNREACHABLE', status: 'DELIVERED' },
    );

    assert.equal(parcel.status, 'OUT_FOR_DELIVERY');
    assert.equal(historiesFor(parcel.id).length, 0);
  });

  it('marks eligible actions on list rows and hides them elsewhere', async () => {
    const originOp = await originOperator('eligible-o');
    const destinationOp = await destinationOperator('eligible-d');

    const booked = seedParcel();
    const ready = seedParcel({
      status: 'RECEIVED_AT_ORIGIN',
      currentBranchId: world.origin.id,
    });
    const transit = seedParcel({ status: 'IN_TRANSIT' });
    const atDestination = seedParcel({
      status: 'RECEIVED_AT_DESTINATION',
      currentBranchId: world.destination.id,
    });
    const out = seedParcel({
      status: 'OUT_FOR_DELIVERY',
      currentBranchId: world.destination.id,
      paymentStatus: 'PAID',
    });
    const failed = seedParcel({
      status: 'DELIVERY_FAILED',
      currentBranchId: world.destination.id,
      lastFailureReason: 'WRONG_ADDRESS',
      deliveryAttempts: 1,
    });

    const actionsFor = async (actor: Actor, id: string): Promise<string[]> => {
      const destined = await getJson<ListEnvelope>(actor, '/parcels?view=destined_here&limit=50');
      const bookedHere = await getJson<ListEnvelope>(actor, '/parcels?view=booked_here&limit=50');
      const row = [...destined.body.data, ...bookedHere.body.data].find(
        (item) => item.id === id,
      );
      assert.ok(row, `parcel ${id} not visible to the actor`);
      return row.availableActions;
    };

    assert.deepEqual(await actionsFor(originOp, booked.id), ['receive-origin']);
    assert.deepEqual(await actionsFor(originOp, ready.id), ['dispatch']);
    assert.deepEqual(await actionsFor(originOp, transit.id), []);
    assert.deepEqual(await actionsFor(destinationOp, atDestination.id), ['out-for-delivery']);
    assert.deepEqual(await actionsFor(destinationOp, out.id), ['fail', 'deliver']);
    assert.deepEqual(await actionsFor(destinationOp, failed.id), ['retry']);
    // The destination operator cannot receive a parcel at its origin.
    assert.deepEqual(await actionsFor(destinationOp, booked.id), []);
  });

  it('never returns parcels from unrelated branches in any page', async () => {
    const operator = await originOperator('isolation');
    for (let index = 0; index < 3; index += 1) {
      seedParcel({
        originBranchId: world.third.id,
        destinationBranchId: world.third.id,
        status: 'RECEIVED_AT_ORIGIN',
        currentBranchId: world.third.id,
      });
    }
    seedParcel();

    const { status, body } = await getJson<ListEnvelope>(
      operator,
      '/parcels?view=destined_here&limit=50',
    );
    assert.equal(status, 200);
    assert.equal(body.data.length, 0);
    assert.deepEqual(body.meta, { page: 1, limit: 50, total: 0, totalPages: 1 });
  });
});
