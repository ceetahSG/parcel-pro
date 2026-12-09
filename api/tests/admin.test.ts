import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import { memoryAdapter, type MemoryDB } from 'better-auth/adapters/memory';
import { Types } from 'mongoose';
import type { UserRole } from '../src/constants/index.ts';
import type {
  AdminBranchInput,
  AdminBranchListParams,
  AdminBranchRecord,
  AdminListResult,
  AdminParcelListParams,
  AdminParcelRecord,
  AdminPaymentEventRecord,
  AdminPaymentListParams,
  AdminPaymentRecord,
  AdminPeriod,
  AdminRepo,
  AdminTimelineRecord,
  BranchCodTotal,
  FailureReasonCount,
  ParcelStatusCount,
  PaymentOutcomeCount,
} from '../src/modules/admin/admin.repo.ts';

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
    if (!nameValue || !nameValue.includes('=')) continue;
    const [name, ...rest] = nameValue.split('=');
    if (name) pairs.push(`${name.trim()}=${rest.join('=').trim()}`);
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

interface ListMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/** A well-formed ObjectId that no fixture uses — for 404 probes. */
const unknownId = (): string => new Types.ObjectId().toString();

interface FakeWorld {
  branches: Map<string, AdminBranchRecord>;
  parcels: AdminParcelRecord[];
  timelines: Map<string, AdminTimelineRecord[]>;
  payments: AdminPaymentRecord[];
  paymentEvents: Map<string, AdminPaymentEventRecord[]>;
  repo: AdminRepo;
  /** Periods handed to the dashboard repo calls, for boundary assertions. */
  capturedPeriods: AdminPeriod[];
  origin: AdminBranchRecord;
  destination: AdminBranchRecord;
  inactive: AdminBranchRecord;
  /** Customer account ids (valid ObjectIds — they are route/query params). */
  custOne: string;
  custTwo: string;
}

const inPeriod = (date: Date, period: AdminPeriod): boolean => {
  if (period.from && date < period.from) return false;
  if (period.to && date > period.to) return false;
  return true;
};

describe('admin dashboard, branch/operator/parcel/payment oversight (Stage 14)', async () => {
  const { default: app } = await import('../src/app.ts');
  const { createAuthInstance, setAuthForTesting } = await import(
    '../src/modules/auth/auth.config.ts'
  );
  const { authService } = await import('../src/modules/auth/auth.service.ts');
  const { setAdminRepoForTesting } = await import('../src/modules/admin/admin.service.ts');
  const { Branch } = await import('../src/modules/branch/branch.model.ts');
  const { AppError } = await import('../src/utils/errors.ts');
  const { USER_ROLES } = await import('../src/constants/index.ts');

  let server: Server;
  let baseUrl: string;
  let memoryDb: MemoryDB;
  let world: FakeWorld;

  // -------------------------------------------------------------------------
  // In-memory admin world (DB-free: mirrors Stage 9/12 repo seams)
  // -------------------------------------------------------------------------

  const branchRecord = (
    branchCode: string,
    name: string,
    district: string,
    area: string,
    status: 'ACTIVE' | 'INACTIVE',
  ): AdminBranchRecord => ({
    // Route params validate ObjectId format (objectIdStringSchema), so every
    // fixture id is a real ObjectId string.
    id: new Types.ObjectId().toString(),
    branchCode,
    name,
    addressLine: `${area} Main Road, ${district}`,
    district,
    area,
    phone: '01700000000',
    status,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  });

  const party = (name: string, district: string) => ({
    name,
    phone: '+8801700000000',
    addressLine: `${district} Road 1`,
    area: district,
    district,
    division: district,
  });

  interface ParcelSeed {
    trackingId: string;
    status: AdminParcelRecord['status'];
    paymentMethod: AdminParcelRecord['paymentMethod'];
    paymentStatus: AdminParcelRecord['paymentStatus'];
    origin: AdminBranchRecord;
    destination: AdminBranchRecord;
    customerId: string;
    customerName: string;
    createdAt: Date;
    lastFailureReason?: AdminParcelRecord['lastFailureReason'];
  }

  const seedParcel = (input: ParcelSeed): AdminParcelRecord => ({
    id: new Types.ObjectId().toString(),
    trackingId: input.trackingId,
    status: input.status,
    paymentMethod: input.paymentMethod,
    paymentStatus: input.paymentStatus,
    weightGrams: 1500,
    billableWeightKg: 2,
    deliveryFeePoisha: 12000,
    codProductAmountPoisha: input.paymentMethod === 'COD' ? 8000 : 0,
    totalDuePoisha: input.paymentMethod === 'COD' ? 20000 : 12000,
    declaredValuePoisha: null,
    category: null,
    description: 'Stage 14 test parcel',
    deliveryAttempts: input.status === 'DELIVERY_FAILED' ? 1 : 0,
    lastFailureReason: input.lastFailureReason ?? null,
    deliveredAt: null,
    cancelledAt: null,
    cancellationReason: null,
    sender: party('Sender', input.origin.district),
    receiver: party('Receiver', input.destination.district),
    customer: { id: input.customerId, name: input.customerName, email: `${input.customerId}@parcel.test` },
    origin: {
      id: input.origin.id,
      branchCode: input.origin.branchCode,
      name: input.origin.name,
      district: input.origin.district,
    },
    destination: {
      id: input.destination.id,
      branchCode: input.destination.branchCode,
      name: input.destination.name,
      district: input.destination.district,
    },
    currentBranch: null,
    statusUpdatedAt: input.createdAt,
    createdAt: input.createdAt,
  });

  const paymentRecord = (
    partial: Partial<AdminPaymentRecord> &
      Pick<AdminPaymentRecord, 'status' | 'kind' | 'amountPoisha' | 'parcelId'>,
  ): AdminPaymentRecord => {
    const id = partial.id ?? new Types.ObjectId().toString();
    return {
      method: partial.kind === 'COD' ? 'CASH' : 'SSLCOMMERZ',
      amountDuePoisha: partial.amountPoisha,
      amountCollectedPoisha: partial.kind === 'COD' ? partial.amountPoisha : null,
      currency: 'BDT',
      transactionId: partial.kind === 'COD' ? null : `TRX-${id}`,
      attemptNo: 1,
      initiatedAt: null,
      paidAt: null,
      failedAt: null,
      cancelledAt: null,
      collectedAt: null,
      failureReason: null,
      refund: null,
      gateway: null,
      parcel: null,
      customer: null,
      branch: null,
      collectedBy: null,
      createdAt: new Date('2026-12-01T00:00:00.000Z'),
      ...partial,
      id,
    };
  };

  const createWorld = (): FakeWorld => {
    const branches = new Map<string, AdminBranchRecord>();
    const addBranch = (record: AdminBranchRecord): AdminBranchRecord => {
      branches.set(record.id, record);
      return record;
    };

    const custOne = new Types.ObjectId().toString();
    const custTwo = new Types.ObjectId().toString();

    const origin = addBranch(branchRecord('DAC-01', 'Dhanmondi Hub', 'Dhaka', 'Dhanmondi', 'ACTIVE'));
    const destination = addBranch(branchRecord('CGP-01', 'Agrabad Hub', 'Chattogram', 'Agrabad', 'ACTIVE'));
    const inactive = addBranch(branchRecord('JHL-01', 'Jashore Hub', 'Jashore', 'Jashore', 'INACTIVE'));

    const parcels: AdminParcelRecord[] = [
      seedParcel({
        trackingId: 'PP-AAAA1111BBBB',
        status: 'IN_TRANSIT',
        paymentMethod: 'PREPAID',
        paymentStatus: 'PAID',
        origin,
        destination,
        customerId: custOne,
        customerName: 'Customer One',
        createdAt: new Date('2026-12-01T06:00:00.000Z'),
      }),
      seedParcel({
        trackingId: 'PP-CCCC2222DDDD',
        status: 'BOOKED',
        paymentMethod: 'COD',
        paymentStatus: 'UNPAID',
        origin,
        destination,
        customerId: custOne,
        customerName: 'Customer One',
        createdAt: new Date('2026-12-02T06:00:00.000Z'),
      }),
      seedParcel({
        trackingId: 'PP-EEEE3333FFFF',
        status: 'DELIVERY_FAILED',
        paymentMethod: 'COD',
        paymentStatus: 'PAID',
        origin: destination,
        destination: origin,
        customerId: custTwo,
        customerName: 'Customer Two',
        createdAt: new Date('2026-11-15T06:00:00.000Z'),
        lastFailureReason: 'WRONG_ADDRESS',
      }),
    ];

    const timelines = new Map<string, AdminTimelineRecord[]>();
    timelines.set(parcels[0].id, [
      {
        id: 'evt-1',
        eventType: 'BOOKED',
        fromStatus: null,
        toStatus: 'BOOKED',
        occurredAt: new Date('2026-12-01T06:00:00.000Z'),
        attemptNo: null,
        failureReason: null,
        branch: null,
        actorRole: 'CUSTOMER',
        note: null,
      },
      {
        id: 'evt-2',
        eventType: 'RECEIVED_AT_ORIGIN',
        fromStatus: 'BOOKED',
        toStatus: 'RECEIVED_AT_ORIGIN',
        occurredAt: new Date('2026-12-01T09:00:00.000Z'),
        attemptNo: null,
        failureReason: null,
        branch: { name: origin.name, area: origin.area, district: origin.district },
        actorRole: 'OPERATOR',
        note: null,
      },
      {
        id: 'evt-3',
        eventType: 'DISPATCHED',
        fromStatus: 'RECEIVED_AT_ORIGIN',
        toStatus: 'IN_TRANSIT',
        occurredAt: new Date('2026-12-02T09:00:00.000Z'),
        attemptNo: null,
        failureReason: null,
        branch: { name: origin.name, area: origin.area, district: origin.district },
        actorRole: 'OPERATOR',
        note: null,
      },
    ]);

    const payments: AdminPaymentRecord[] = [
      paymentRecord({
        status: 'PAID',
        kind: 'PREPAID',
        amountPoisha: 15000,
        parcelId: parcels[0].id,
        parcel: {
          id: parcels[0].id,
          trackingId: parcels[0].trackingId,
          status: parcels[0].status,
          paymentStatus: parcels[0].paymentStatus,
        },
        paidAt: new Date('2026-12-01T07:00:00.000Z'),
        initiatedAt: new Date('2026-12-01T06:30:00.000Z'),
        customer: { id: custOne, name: 'Customer One', email: 'cust-one@parcel.test' },
        createdAt: new Date('2026-12-01T06:30:00.000Z'),
      }),
      paymentRecord({
        status: 'PENDING',
        kind: 'PREPAID',
        amountPoisha: 12000,
        parcelId: parcels[1].id,
        initiatedAt: new Date('2026-12-03T08:00:00.000Z'),
        customer: { id: custOne, name: 'Customer One', email: 'cust-one@parcel.test' },
        createdAt: new Date('2026-12-03T08:00:00.000Z'),
      }),
      paymentRecord({
        status: 'FAILED',
        kind: 'PREPAID',
        amountPoisha: 13000,
        parcelId: parcels[2].id,
        failedAt: new Date('2026-12-04T08:00:00.000Z'),
        failureReason: 'Insufficient funds',
        customer: { id: custTwo, name: 'Customer Two', email: 'cust-two@parcel.test' },
        createdAt: new Date('2026-12-04T07:55:00.000Z'),
      }),
      paymentRecord({
        status: 'PAID',
        kind: 'COD',
        amountPoisha: 20000,
        parcelId: parcels[2].id,
        parcel: {
          id: parcels[2].id,
          trackingId: parcels[2].trackingId,
          status: parcels[2].status,
          paymentStatus: parcels[2].paymentStatus,
        },
        paidAt: new Date('2026-12-05T10:00:00.000Z'),
        collectedAt: new Date('2026-12-05T10:00:00.000Z'),
        branch: {
          id: destination.id,
          branchCode: destination.branchCode,
          name: destination.name,
          district: destination.district,
        },
        collectedBy: { id: 'op-one', name: 'Operator One', email: 'op-one@parcel.test' },
        customer: { id: custTwo, name: 'Customer Two', email: 'cust-two@parcel.test' },
        createdAt: new Date('2026-12-05T10:00:00.000Z'),
      }),
    ];

    const paymentEvents = new Map<string, AdminPaymentEventRecord[]>();
    paymentEvents.set(payments[0].id, [
      {
        id: 'pevt-1',
        provider: 'SSLCOMMERZ',
        eventType: 'TRANSACTION_STATUS',
        signatureValid: true,
        processingStatus: 'PROCESSED',
        result: 'payment confirmed',
        error: null,
        receivedAt: new Date('2026-12-01T07:00:01.000Z'),
        processedAt: new Date('2026-12-01T07:00:02.000Z'),
      },
    ]);

    const capturedPeriods: AdminPeriod[] = [];

    const groupStatus = (rows: AdminParcelRecord[], period?: AdminPeriod): ParcelStatusCount[] => {
      const counts = new Map<string, number>();
      for (const row of rows) {
        if (period && !inPeriod(row.createdAt, period)) continue;
        counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
      }
      return [...counts.entries()].map(([status, count]) => ({ status: status as ParcelStatusCount['status'], count }));
    };

    const listWithPagination = <T>(
      rows: T[],
      page: number,
      limit: number,
    ): AdminListResult<T> => ({
      items: rows.slice((page - 1) * limit, page * limit),
      total: rows.length,
    });

    const repo: AdminRepo = {
      countBranches: async (status) =>
        [...branches.values()].filter((branch) => !status || branch.status === status).length,

      countParcels: async (period) => {
        capturedPeriods.push(period);
        return world.parcels.filter((parcel) => inPeriod(parcel.createdAt, period)).length;
      },

      countParcelsByStatus: async (period) => groupStatus(world.parcels, period),

      countFailedDeliveriesByReason: async (period) => {
        const counts = new Map<string | null, number>();
        for (const parcel of world.parcels) {
          if (parcel.status !== 'DELIVERY_FAILED') continue;
          if (!inPeriod(parcel.createdAt, period)) continue;
          counts.set(parcel.lastFailureReason, (counts.get(parcel.lastFailureReason) ?? 0) + 1);
        }
        return [...counts.entries()].map(([reason, count]) => ({
          reason: reason as FailureReasonCount['reason'],
          count,
        }));
      },

      paymentsByOutcome: async (period) => {
        const counts = new Map<string, { count: number; amount: number }>();
        for (const payment of world.payments) {
          if (!inPeriod(payment.createdAt, period)) continue;
          const entry = counts.get(payment.status) ?? { count: 0, amount: 0 };
          entry.count += 1;
          entry.amount += payment.amountPoisha;
          counts.set(payment.status, entry);
        }
        return [...counts.entries()].map(([status, entry]) => ({
          status: status as PaymentOutcomeCount['status'],
          count: entry.count,
          amountPoisha: entry.amount,
        }));
      },

      countPaidPrepaid: async (period) =>
        world.payments.filter(
          (payment) =>
            payment.kind === 'PREPAID' &&
            payment.status === 'PAID' &&
            payment.paidAt !== null &&
            inPeriod(payment.paidAt, period),
        ).length,

      sumPrepaidRevenue: async (period) =>
        world.payments
          .filter(
            (payment) =>
              payment.kind === 'PREPAID' &&
              payment.status === 'PAID' &&
              payment.paidAt !== null &&
              inPeriod(payment.paidAt, period),
          )
          .reduce((sum, payment) => sum + payment.amountPoisha, 0),

      sumCodCollected: async (period) =>
        world.payments
          .filter(
            (payment) =>
              payment.kind === 'COD' &&
              payment.status === 'PAID' &&
              payment.paidAt !== null &&
              inPeriod(payment.paidAt, period),
          )
          .reduce((sum, payment) => sum + payment.amountPoisha, 0),

      countPendingPrepaid: async (period) =>
        world.payments.filter(
          (payment) =>
            payment.kind === 'PREPAID' &&
            (payment.status === 'INITIATED' || payment.status === 'PENDING') &&
            payment.initiatedAt !== null &&
            inPeriod(payment.initiatedAt, period),
        ).length,

      countFailedPrepaid: async (period) =>
        world.payments.filter(
          (payment) =>
            payment.kind === 'PREPAID' &&
            payment.status === 'FAILED' &&
            payment.failedAt !== null &&
            inPeriod(payment.failedAt, period),
        ).length,

      codTotalsByBranch: async (period) => {
        const totals = new Map<string, BranchCodTotal>();
        for (const payment of world.payments) {
          if (payment.kind !== 'COD' || payment.status !== 'PAID') continue;
          if (payment.paidAt === null || !inPeriod(payment.paidAt, period)) continue;
          const branchId = payment.branch?.id ?? '';
          const entry = totals.get(branchId) ?? { branchId, count: 0, amountPoisha: 0 };
          entry.count += 1;
          entry.amountPoisha += payment.amountPoisha;
          totals.set(branchId, entry);
        }
        return [...totals.values()];
      },

      listBranches: async (params: AdminBranchListParams) => {
        let rows = [...branches.values()];
        if (params.status) rows = rows.filter((branch) => branch.status === params.status);
        if (params.search) {
          const needle = params.search.toLowerCase();
          rows = rows.filter(
            (branch) =>
              branch.branchCode.toLowerCase().includes(needle) ||
              branch.name.toLowerCase().includes(needle) ||
              branch.district.toLowerCase().includes(needle) ||
              branch.area.toLowerCase().includes(needle),
          );
        }
        rows.sort((a, b) => a.branchCode.localeCompare(b.branchCode));
        return listWithPagination(rows, params.page, params.limit);
      },

      getBranch: async (id) => branches.get(id) ?? null,

      createBranch: async (input: AdminBranchInput) => {
        const duplicate = [...branches.values()].find(
          (branch) => branch.branchCode === input.branchCode,
        );
        if (duplicate) {
          throw new AppError(409, 'CONFLICT', 'A branch with this code already exists.');
        }
        const record: AdminBranchRecord = {
          id: new Types.ObjectId().toString(),
          ...input,
          status: 'ACTIVE',
          createdAt: new Date('2026-12-09T00:00:00.000Z'),
          updatedAt: new Date('2026-12-09T00:00:00.000Z'),
        };
        branches.set(record.id, record);
        return record;
      },

      updateBranch: async (id, patch) => {
        const existing = branches.get(id);
        if (!existing) return null;
        const updated: AdminBranchRecord = {
          ...existing,
          ...patch,
          updatedAt: new Date('2026-12-09T00:00:00.000Z'),
        };
        branches.set(id, updated);
        return updated;
      },

      setBranchStatus: async (id, status) => {
        const existing = branches.get(id);
        if (!existing) return null;
        const updated: AdminBranchRecord = { ...existing, status };
        branches.set(id, updated);
        return updated;
      },

      aggregateBranchParcels: async (branchId) =>
        groupStatus(
          world.parcels.filter(
            (parcel) => parcel.origin?.id === branchId || parcel.destination?.id === branchId,
          ),
        ),

      listParcels: async (params: AdminParcelListParams) => {
        let rows = [...world.parcels];
        if (params.search) {
          const needle = params.search.toLowerCase();
          rows = rows.filter((parcel) => parcel.trackingId.toLowerCase().includes(needle));
        }
        if (params.status) rows = rows.filter((parcel) => parcel.status === params.status);
        if (params.paymentStatus) {
          rows = rows.filter((parcel) => parcel.paymentStatus === params.paymentStatus);
        }
        if (params.originBranchId) {
          rows = rows.filter((parcel) => parcel.origin?.id === params.originBranchId);
        }
        if (params.destinationBranchId) {
          rows = rows.filter((parcel) => parcel.destination?.id === params.destinationBranchId);
        }
        if (params.customerId) {
          rows = rows.filter((parcel) => parcel.customer?.id === params.customerId);
        }
        rows.sort((a, b) => {
          const left = params.sortField === 'trackingId' ? a.trackingId : a.createdAt.getTime();
          const right = params.sortField === 'trackingId' ? b.trackingId : b.createdAt.getTime();
          if (left === right) return 0;
          const order = left > right ? 1 : -1;
          return params.sortDir === 'asc' ? order : -order;
        });
        return listWithPagination(rows, params.page, params.limit);
      },

      getParcel: async (id) => world.parcels.find((parcel) => parcel.id === id) ?? null,

      listParcelTimeline: async (parcelId) => world.timelines.get(parcelId) ?? [],

      listParcelPayments: async (parcelId) =>
        world.payments.filter((payment) => payment.parcelId === parcelId),

      listPayments: async (params: AdminPaymentListParams) => {
        let rows = [...world.payments];
        if (params.kind) rows = rows.filter((payment) => payment.kind === params.kind);
        if (params.method) rows = rows.filter((payment) => payment.method === params.method);
        if (params.status) rows = rows.filter((payment) => payment.status === params.status);
        if (params.branchId) rows = rows.filter((payment) => payment.branch?.id === params.branchId);
        rows = rows.filter((payment) => inPeriod(payment.createdAt, params.period));
        rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return listWithPagination(rows, params.page, params.limit);
      },

      getPayment: async (id) => world.payments.find((payment) => payment.id === id) ?? null,

      listPaymentEvents: async (paymentId) => world.paymentEvents.get(paymentId) ?? [],
    };

    return {
      branches,
      parcels,
      timelines,
      payments,
      paymentEvents,
      repo,
      capturedPeriods,
      origin,
      destination,
      inactive,
      custOne,
      custTwo,
    };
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
      name: 'Stage 14 User',
      email,
      password: 'Password123!',
      role,
      ...extra,
    });
    return signIn(email);
  };

  const adminFetch = (
    actor: Actor,
    path: string,
    init: { method?: string; body?: unknown } = {},
  ): Promise<Response> => {
    const method = init.method ?? 'GET';
    return fetch(`${baseUrl}/api/v1/admin${path}`, {
      method,
      headers: {
        ...(method !== 'GET' ? { 'content-type': 'application/json' } : {}),
        cookie: actor.cookie,
      },
      ...(method !== 'GET' ? { body: JSON.stringify(init.body ?? {}) } : {}),
    });
  };

  const expectError = async (
    res: Response,
    statusCode: number,
    code: string,
  ): Promise<ErrorEnvelope> => {
    assert.equal(res.status, statusCode, await res.clone().text());
    const body = (await res.json()) as ErrorEnvelope;
    assert.equal(body.success, false);
    assert.equal(body.error.code, code);
    return body;
  };

  const expectAdminError = async (
    actor: Actor,
    path: string,
    statusCode: number,
    code: string,
    init: { method?: string; body?: unknown } = {},
  ): Promise<ErrorEnvelope> => expectError(await adminFetch(actor, path, init), statusCode, code);

  const getJson = async <T>(
    actor: Actor,
    path: string,
  ): Promise<{ status: number; body: T; meta?: ListMeta }> => {
    const res = await adminFetch(actor, path);
    const envelope = (await res.json()) as { success: boolean; data: T; meta?: ListMeta };
    return { status: res.status, body: envelope.data, meta: envelope.meta };
  };

  interface DashboardEnvelope {
    success: boolean;
    data: {
      period: { from: string | null; to: string | null; timezone: string };
      totals: Record<string, number>;
      breakdowns: {
        parcelsByStatus: ParcelStatusCount[];
        codByBranch: Array<{ branch: { id: string; name: string } | null; count: number; amountPoisha: number }>;
        failedByReason: FailureReasonCount[];
        paymentsByOutcome: PaymentOutcomeCount[];
      };
    };
  }

  /** Every Stage 14 admin endpoint, for the shared RBAC sweep. */
  const ADMIN_ENDPOINTS: Array<{ path: string; method: 'GET' | 'PATCH' | 'POST'; body?: unknown }> = [
    { path: '/dashboard', method: 'GET' },
    { path: '/branches', method: 'GET' },
    { path: '/branches', method: 'POST', body: {} },
    { path: '/branches/branch-dac-01', method: 'GET' },
    { path: '/branches/branch-dac-01', method: 'PATCH', body: {} },
    { path: '/branches/branch-dac-01/status', method: 'PATCH', body: {} },
    { path: '/parcels', method: 'GET' },
    { path: '/parcels/parcel-pp-aaaa1111bbbb', method: 'GET' },
    { path: '/payments', method: 'GET' },
    { path: '/payments/pay-1', method: 'GET' },
  ];

  before(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;

    // `ensureActiveBranch` (operator assignment) and the operator branch scope
    // read branches fresh from the DB; the in-memory world owns the fixtures,
    // so the model lookup is redirected there — same trick as auth/operator tests.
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
    world = createWorld();
    setAdminRepoForTesting(world.repo);
    initMemoryAuth();
  });

  after(() => {
    setAdminRepoForTesting(null);
    setAuthForTesting(null);
    mock.restoreAll();
    server.close();
  });

  // -------------------------------------------------------------------------
  // Authentication, RBAC
  // -------------------------------------------------------------------------

  it('requires authentication on every Stage 14 admin endpoint', async () => {
    for (const endpoint of ADMIN_ENDPOINTS) {
      const res = await fetch(`${baseUrl}/api/v1/admin${endpoint.path}`, {
        method: endpoint.method,
        ...(endpoint.method !== 'GET'
          ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(endpoint.body ?? {}) }
          : {}),
      });
      await expectError(res, 401, 'UNAUTHENTICATED');
    }
  });

  it('blocks customers and operators from every Stage 14 admin endpoint', async () => {
    const customer = await provisionAndSignIn('cust-rbac@parcel.test', USER_ROLES.CUSTOMER);
    const operator = await provisionAndSignIn('op-rbac@parcel.test', USER_ROLES.OPERATOR, {
      branchId: world.origin.id,
      employeeId: 'OPR-RBAC-1',
    });

    for (const actor of [customer, operator]) {
      for (const endpoint of ADMIN_ENDPOINTS) {
        await expectAdminError(
          actor,
          endpoint.path,
          403,
          'FORBIDDEN',
          endpoint.method !== 'GET' ? { method: endpoint.method, body: endpoint.body } : {},
        );
      }
    }

    // Nothing was mutated by the rejected attempts.
    assert.equal(world.origin.status, 'ACTIVE');
    assert.equal(world.parcels[0].status, 'IN_TRANSIT');
  });

  // -------------------------------------------------------------------------
  // Dashboard (ADM-01)
  // -------------------------------------------------------------------------

  it('returns accurate all-time dashboard totals and breakdowns', async () => {
    const admin = await provisionAndSignIn('admin-dash@parcel.test', USER_ROLES.ADMIN);
    await provisionAndSignIn('cust-a@parcel.test', USER_ROLES.CUSTOMER);
    await provisionAndSignIn('cust-b@parcel.test', USER_ROLES.CUSTOMER);
    await provisionAndSignIn('op-a@parcel.test', USER_ROLES.OPERATOR, {
      branchId: world.origin.id,
      employeeId: 'OPR-DASH-1',
    });

    const { status, body: data } = await getJson<DashboardEnvelope['data']>(admin, '/dashboard');
    assert.equal(status, 200);

    assert.deepEqual(data.period, { from: null, to: null, timezone: 'Asia/Dhaka' });
    assert.equal(data.totals.customers, 2);
    assert.equal(data.totals.operators, 1);
    assert.equal(data.totals.branches, 3);
    assert.equal(data.totals.activeBranches, 2);
    assert.equal(data.totals.parcels, 3);
    assert.equal(data.totals.inTransit, 1);
    assert.equal(data.totals.delivered, 0);
    assert.equal(data.totals.failedDeliveries, 1);
    assert.equal(data.totals.successfulPrepaidPayments, 1);
    assert.equal(data.totals.prepaidRevenuePoisha, 15000);
    assert.equal(data.totals.codCollectedPoisha, 20000);
    assert.equal(data.totals.pendingPrepaid, 1);
    assert.equal(data.totals.failedPayments, 1);

    // parcelsByStatus is canonical and zero-filled (reproducible per §5.11).
    assert.equal(data.breakdowns.parcelsByStatus.length, 8);
    const byStatus = new Map(data.breakdowns.parcelsByStatus.map((row) => [row.status, row.count]));
    assert.equal(byStatus.get('BOOKED'), 1);
    assert.equal(byStatus.get('IN_TRANSIT'), 1);
    assert.equal(byStatus.get('DELIVERY_FAILED'), 1);
    assert.equal(byStatus.get('DELIVERED'), 0);

    const outcome = new Map(data.breakdowns.paymentsByOutcome.map((row) => [row.status, row]));
    assert.equal(outcome.get('PAID')?.count, 2);
    assert.equal(outcome.get('PAID')?.amountPoisha, 35000);
    assert.equal(outcome.get('PENDING')?.count, 1);
    assert.equal(outcome.get('FAILED')?.count, 1);

    assert.equal(data.breakdowns.codByBranch.length, 1);
    assert.equal(data.breakdowns.codByBranch[0].branch?.name, 'Agrabad Hub');
    assert.equal(data.breakdowns.codByBranch[0].amountPoisha, 20000);

    assert.deepEqual(data.breakdowns.failedByReason, [
      { reason: 'WRONG_ADDRESS', count: 1 },
    ]);
  });

  it('scopes payment metrics to the requested Asia/Dhaka day and validates the range', async () => {
    const admin = await provisionAndSignIn('admin-period@parcel.test', USER_ROLES.ADMIN);

    const { body: data } = await getJson<DashboardEnvelope['data']>(
      admin,
      '/dashboard?from=2026-12-01&to=2026-12-01',
    );
    assert.deepEqual(data.period, { from: '2026-12-01', to: '2026-12-01', timezone: 'Asia/Dhaka' });

    // Dhaka day 2026-12-01 = 2026-11-30T18:00Z .. 2026-12-01T17:59:59.999Z.
    const bounds = world.capturedPeriods.at(-1);
    assert.ok(bounds);
    assert.equal(bounds.from?.toISOString(), '2026-11-30T18:00:00.000Z');
    assert.equal(bounds.to?.toISOString(), '2026-12-01T17:59:59.999Z');
    // pay-1 (paid 2026-12-01T07:00Z) is inside; pay-4 (2026-12-05) is not.
    assert.equal(data.totals.prepaidRevenuePoisha, 15000);
    assert.equal(data.totals.codCollectedPoisha, 0);

    await expectAdminError(admin, '/dashboard?from=2026-13-45', 400, 'VALIDATION_ERROR');
    await expectAdminError(admin, '/dashboard?from=2026-12-05&to=2026-12-01', 400, 'VALIDATION_ERROR');
  });

  it('enforces pagination limits on admin list queries', async () => {
    const admin = await provisionAndSignIn('admin-limits@parcel.test', USER_ROLES.ADMIN);

    await expectAdminError(admin, '/branches?limit=101', 400, 'VALIDATION_ERROR');
    await expectAdminError(admin, '/branches?page=0', 400, 'VALIDATION_ERROR');
    await expectAdminError(admin, '/parcels?limit=0', 400, 'VALIDATION_ERROR');
    await expectAdminError(admin, '/payments?limit=500', 400, 'VALIDATION_ERROR');
    await expectAdminError(admin, '/parcels?sort=password:desc', 400, 'VALIDATION_ERROR');
  });

  // -------------------------------------------------------------------------
  // Branches (ADM-02)
  // -------------------------------------------------------------------------

  it('lists branches with search, status filter and pagination metadata', async () => {
    const admin = await provisionAndSignIn('admin-branches@parcel.test', USER_ROLES.ADMIN);

    const all = await getJson<AdminBranchRecord[]>(admin, '/branches');
    assert.equal(all.status, 200);
    assert.equal(all.meta?.total, 3);
    assert.equal(all.meta?.totalPages, 1);

    const active = await getJson<AdminBranchRecord[]>(admin, '/branches?status=ACTIVE');
    assert.equal(active.body.length, 2);

    const search = await getJson<AdminBranchRecord[]>(admin, '/branches?search=jashore');
    assert.equal(search.body.length, 1);
    assert.equal(search.body[0].branchCode, 'JHL-01');

    const page = await getJson<AdminBranchRecord[]>(admin, '/branches?page=2&limit=2');
    assert.equal(page.body.length, 1);
    assert.deepEqual(page.meta, { page: 2, limit: 2, total: 3, totalPages: 2 });
  });

  it('creates a branch with normalized code and rejects duplicates and unknown fields', async () => {
    const admin = await provisionAndSignIn('admin-create-branch@parcel.test', USER_ROLES.ADMIN);

    const created = await adminFetch(admin, '/branches', {
      method: 'POST',
      body: {
        branchCode: 'syl-01',
        name: 'Ambarkhana Hub',
        addressLine: 'Ambarkhana Main Road, Sylhet',
        district: 'Sylhet',
        area: 'Ambarkhana',
        phone: '01812345678',
      },
    });
    assert.equal(created.status, 201, await created.clone().text());
    const createdBody = (await created.json()) as { success: boolean; data: AdminBranchRecord };
    assert.equal(createdBody.data.branchCode, 'SYL-01');
    assert.equal(createdBody.data.status, 'ACTIVE');

    // Duplicate code (case-insensitive) → 409 CONFLICT.
    await expectAdminError(
      admin,
      '/branches',
      409,
      'CONFLICT',
      {
        method: 'POST',
        body: {
          branchCode: 'SYL-01',
          name: 'Duplicate Hub',
          addressLine: 'Duplicate address line',
          district: 'Sylhet',
          area: 'Ambarkhana',
          phone: '01812345678',
        },
      },
    );

    // Missing required field → 400 with a per-field detail.
    const missing = await expectAdminError(admin, '/branches', 400, 'VALIDATION_ERROR', {
      method: 'POST',
      body: { branchCode: 'RNG-01', name: 'Rangpur Hub', district: 'Rangpur', area: 'Jail Road', phone: '01912345678' },
    });
    assert.ok(missing.error.details?.some((detail) => detail.field === 'addressLine'));

    // Mass assignment: `status` and `createdAt` are not writable here.
    const massAssignment = await expectAdminError(admin, '/branches', 400, 'VALIDATION_ERROR', {
      method: 'POST',
      body: {
        branchCode: 'BSC-01',
        name: 'Bogura Hub',
        addressLine: 'Bogura Main Road',
        district: 'Bogura',
        area: 'Sherpur',
        phone: '01612345678',
        status: 'ACTIVE',
        createdAt: new Date().toISOString(),
      },
    });
    assert.ok((massAssignment.error.details?.length ?? 0) > 0);
  });

  it('edits branch information without allowing status flips through the edit body', async () => {
    const admin = await provisionAndSignIn('admin-edit-branch@parcel.test', USER_ROLES.ADMIN);

    const updated = await adminFetch(admin, `/branches/${world.destination.id}`, {
      method: 'PATCH',
      body: { name: 'Agrabad Hub (Renamed)', phone: '01512345678' },
    });
    assert.equal(updated.status, 200, await updated.clone().text());
    const body = (await updated.json()) as { data: AdminBranchRecord };
    assert.equal(body.data.name, 'Agrabad Hub (Renamed)');
    assert.equal(body.data.branchCode, 'CGP-01');
    assert.equal(body.data.status, 'ACTIVE');

    // `status` only moves through /status — the edit body rejects it.
    await expectAdminError(admin, `/branches/${world.destination.id}`, 400, 'VALIDATION_ERROR', {
      method: 'PATCH',
      body: { status: 'INACTIVE' },
    });
    await expectAdminError(admin, `/branches/${world.destination.id}`, 400, 'VALIDATION_ERROR', {
      method: 'PATCH',
      body: {},
    });
    await expectAdminError(admin, `/branches/${unknownId()}`, 404, 'NOT_FOUND', {
      method: 'PATCH',
      body: { name: 'Ghost Hub' },
    });
  });

  it('activates and deactivates branches and reports operational stats in detail', async () => {
    const admin = await provisionAndSignIn('admin-branch-status@parcel.test', USER_ROLES.ADMIN);
    await provisionAndSignIn('op-branch@parcel.test', USER_ROLES.OPERATOR, {
      branchId: world.origin.id,
      employeeId: 'OPR-BR-1',
    });

    const deactivated = await adminFetch(admin, `/branches/${world.origin.id}/status`, {
      method: 'PATCH',
      body: { status: 'INACTIVE' },
    });
    assert.equal(deactivated.status, 200, await deactivated.clone().text());
    const body = (await deactivated.json()) as { data: AdminBranchRecord };
    assert.equal(body.data.status, 'INACTIVE');

    // Invalid status value is rejected by the enum.
    await expectAdminError(admin, `/branches/${world.origin.id}/status`, 400, 'VALIDATION_ERROR', {
      method: 'PATCH',
      body: { status: 'DELETED' },
    });

    const reactivated = await adminFetch(admin, `/branches/${world.origin.id}/status`, {
      method: 'PATCH',
      body: { status: 'ACTIVE' },
    });
    assert.equal(reactivated.status, 200);

    const detail = await getJson<{
      branch: AdminBranchRecord;
      stats: { operators: number; parcels: { total: number; byStatus: ParcelStatusCount[] } };
    }>(admin, `/branches/${world.origin.id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.branch.branchCode, 'DAC-01');
    assert.equal(detail.body.stats.operators, 1);
    // DAC-01 is origin of p1+p2 and destination of p3 → all three parcels.
    assert.equal(detail.body.stats.parcels.total, 3);

    await expectAdminError(admin, `/branches/${unknownId()}`, 404, 'NOT_FOUND');
  });

  // -------------------------------------------------------------------------
  // Operators and customers (ADM-03, ADM-04)
  // -------------------------------------------------------------------------

  it('creates operators with an active branch and rejects invalid branch assignment', async () => {
    const admin = await provisionAndSignIn('admin-create-op@parcel.test', USER_ROLES.ADMIN);

    const created = await adminFetch(admin, '/operators', {
      method: 'POST',
      body: {
        name: 'Rafiq Hasan',
        email: 'rafiq@parcel.test',
        password: 'Password123!',
        branchId: world.origin.id,
      },
    });
    assert.equal(created.status, 201, await created.clone().text());
    const createdBody = (await created.json()) as { data: Record<string, unknown> };
    assert.equal(createdBody.data.role, 'OPERATOR');
    assert.equal(createdBody.data.branchId, world.origin.id);
    // Never any credential material in the response.
    assert.equal('password' in createdBody.data, false);
    assert.equal('token' in createdBody.data, false);

    // Inactive branch → 400 BRANCH_UNAVAILABLE.
    await expectAdminError(admin, '/operators', 400, 'BRANCH_UNAVAILABLE', {
      method: 'POST',
      body: {
        name: 'Inactive Branch Op',
        email: 'inactive-op@parcel.test',
        password: 'Password123!',
        branchId: world.inactive.id,
      },
    });

    // Unknown branch → 400 BRANCH_UNAVAILABLE.
    await expectAdminError(admin, '/operators', 400, 'BRANCH_UNAVAILABLE', {
      method: 'POST',
      body: {
        name: 'Ghost Branch Op',
        email: 'ghost-op@parcel.test',
        password: 'Password123!',
        branchId: unknownId(),
      },
    });

    // Mass assignment: role is forced server-side; a supplied role is rejected.
    await expectAdminError(admin, '/operators', 400, 'VALIDATION_ERROR', {
      method: 'POST',
      body: {
        name: 'Sneaky Admin',
        email: 'sneaky@parcel.test',
        password: 'Password123!',
        branchId: world.origin.id,
        role: 'ADMIN',
      },
    });
  });

  it('deactivating an operator revokes its live session immediately', async () => {
    const admin = await provisionAndSignIn('admin-lock-op@parcel.test', USER_ROLES.ADMIN);
    const operator = await provisionAndSignIn('lockable-op@parcel.test', USER_ROLES.OPERATOR, {
      branchId: world.origin.id,
      employeeId: 'OPR-LOCK-1',
    });

    // The operator's session works before deactivation (profile endpoint —
    // this suite does not fake the operator repo, which /operator/* would use).
    const before = await fetch(`${baseUrl}/api/v1/me`, { headers: { cookie: operator.cookie } });
    assert.equal(before.status, 200, await before.clone().text());

    // Capture the live session token before deactivation deletes the row, so
    // phase 2 can resurrect the exact session the cookie still carries.
    const originalToken = memoryDb.session.find(
      (session) => session.userId === operator.userId,
    )?.token as string | undefined;
    assert.equal(typeof originalToken, 'string');

    const deactivated = await adminFetch(admin, `/operators/${operator.userId}`, {
      method: 'PATCH',
      body: { accountStatus: 'DEACTIVATED', reason: 'Left the company' },
    });
    assert.equal(deactivated.status, 200, await deactivated.clone().text());

    // Phase 1: every session was revoked — the old cookie dies at session
    // resolution, so the operator route is unreachable (401, no grace period).
    const revoked = await fetch(`${baseUrl}/api/v1/operator/dashboard`, {
      headers: { cookie: operator.cookie },
    });
    await expectError(revoked, 401, 'UNAUTHENTICATED');

    // Phase 2: even a session that survived revocation (race / stale store)
    // is refused by the fresh account-status read with 403 ACCOUNT_INACTIVE.
    memoryDb.session.push({
      id: randomUUID(),
      token: originalToken as string,
      userId: operator.userId,
      expiresAt: new Date(Date.now() + 3_600_000),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const resurrected = await fetch(`${baseUrl}/api/v1/operator/dashboard`, {
      headers: { cookie: operator.cookie },
    });
    await expectError(resurrected, 403, 'ACCOUNT_INACTIVE');
  });

  it('deactivating a customer revokes its live session immediately and requires a reason', async () => {
    const admin = await provisionAndSignIn('admin-lock-cust@parcel.test', USER_ROLES.ADMIN);
    const customer = await provisionAndSignIn('lockable-cust@parcel.test', USER_ROLES.CUSTOMER);

    const before = await fetch(`${baseUrl}/api/v1/me`, { headers: { cookie: customer.cookie } });
    assert.equal(before.status, 200, await before.clone().text());

    const originalToken = memoryDb.session.find(
      (session) => session.userId === customer.userId,
    )?.token as string | undefined;
    assert.equal(typeof originalToken, 'string');

    // Suspend/deactivate without a reason → 400.
    await expectAdminError(admin, `/users/${customer.userId}/status`, 400, 'VALIDATION_ERROR', {
      method: 'PATCH',
      body: { accountStatus: 'DEACTIVATED' },
    });

    const deactivated = await adminFetch(admin, `/users/${customer.userId}/status`, {
      method: 'PATCH',
      body: { accountStatus: 'DEACTIVATED', reason: 'Requested account closure' },
    });
    assert.equal(deactivated.status, 200, await deactivated.clone().text());

    // Phase 1: sessions revoked — the old cookie is dead immediately.
    const revoked = await fetch(`${baseUrl}/api/v1/me`, { headers: { cookie: customer.cookie } });
    await expectError(revoked, 401, 'UNAUTHENTICATED');

    // Phase 2: a surviving session is still refused by the fresh status read.
    memoryDb.session.push({
      id: randomUUID(),
      token: originalToken as string,
      userId: customer.userId,
      expiresAt: new Date(Date.now() + 3_600_000),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const resurrected = await fetch(`${baseUrl}/api/v1/me`, {
      headers: { cookie: customer.cookie },
    });
    await expectError(resurrected, 403, 'ACCOUNT_INACTIVE');
  });

  it('searches and filters the customer and operator lists with pagination metadata', async () => {
    const admin = await provisionAndSignIn('admin-lists@parcel.test', USER_ROLES.ADMIN);
    await provisionAndSignIn('findme-cust@parcel.test', USER_ROLES.CUSTOMER);
    await provisionAndSignIn('other-cust@parcel.test', USER_ROLES.CUSTOMER);
    await provisionAndSignIn('findme-op@parcel.test', USER_ROLES.OPERATOR, {
      branchId: world.origin.id,
      employeeId: 'OPR-FIND-1',
    });

    const customers = await getJson<Array<{ id: string; email: string; role: string }>>(
      admin,
      '/users?role=CUSTOMER&search=findme',
    );
    assert.equal(customers.status, 200);
    assert.equal(customers.body.length, 1);
    assert.equal(customers.body[0].email, 'findme-cust@parcel.test');
    assert.equal(customers.meta?.total, 1);

    const allCustomers = await getJson<unknown[]>(admin, '/users?role=CUSTOMER');
    assert.equal(allCustomers.meta?.total, 2);

    const operators = await getJson<Array<{ email: string; branchId: string | null }>>(
      admin,
      '/operators?search=findme',
    );
    assert.equal(operators.body.length, 1);
    assert.equal(operators.body[0].branchId, world.origin.id);

    const paged = await getJson<unknown[]>(admin, '/users?role=CUSTOMER&page=1&limit=2');
    assert.deepEqual(paged.meta, { page: 1, limit: 2, total: 2, totalPages: 1 });

    // A customer-scoped status body can never touch privileged fields.
    await expectAdminError(admin, `/users/${admin.userId}/status`, 409, 'LAST_ADMIN_PROTECTED', {
      method: 'PATCH',
      body: { accountStatus: 'DEACTIVATED', reason: 'Trying to lock self out' },
    });
  });

  // -------------------------------------------------------------------------
  // Parcels (ADM-05)
  // -------------------------------------------------------------------------

  it('lists all parcels with tracking-ID search, filters and pagination', async () => {
    const admin = await provisionAndSignIn('admin-parcels@parcel.test', USER_ROLES.ADMIN);

    const all = await getJson<AdminParcelRecord[]>(admin, '/parcels');
    assert.equal(all.meta?.total, 3);

    const search = await getJson<AdminParcelRecord[]>(admin, '/parcels?search=PP-cccc');
    assert.equal(search.body.length, 1);
    assert.equal(search.body[0].trackingId, 'PP-CCCC2222DDDD');

    const failed = await getJson<AdminParcelRecord[]>(admin, '/parcels?status=DELIVERY_FAILED');
    assert.equal(failed.body.length, 1);
    assert.equal(failed.body[0].trackingId, 'PP-EEEE3333FFFF');

    const unpaid = await getJson<AdminParcelRecord[]>(admin, '/parcels?paymentStatus=UNPAID');
    assert.equal(unpaid.body.length, 1);
    assert.equal(unpaid.body[0].trackingId, 'PP-CCCC2222DDDD');

    const fromOrigin = await getJson<AdminParcelRecord[]>(
      admin,
      `/parcels?originBranchId=${world.origin.id}`,
    );
    assert.equal(fromOrigin.body.length, 2);

    const toDestination = await getJson<AdminParcelRecord[]>(
      admin,
      `/parcels?destinationBranchId=${world.destination.id}`,
    );
    assert.equal(toDestination.body.length, 2);

    const sorted = await getJson<AdminParcelRecord[]>(admin, '/parcels?sort=trackingId:asc');
    assert.deepEqual(
      sorted.body.map((parcel) => parcel.trackingId),
      ['PP-AAAA1111BBBB', 'PP-CCCC2222DDDD', 'PP-EEEE3333FFFF'],
    );

    const paged = await getJson<AdminParcelRecord[]>(admin, '/parcels?page=2&limit=2');
    assert.equal(paged.body.length, 1);
    assert.deepEqual(paged.meta, { page: 2, limit: 2, total: 3, totalPages: 2 });
  });

  it('returns a customer parcel history through the customerId filter', async () => {
    const admin = await provisionAndSignIn('admin-cust-history@parcel.test', USER_ROLES.ADMIN);

    const history = await getJson<AdminParcelRecord[]>(admin, `/parcels?customerId=${world.custOne}`);
    assert.equal(history.meta?.total, 2);
    assert.ok(history.body.every((parcel) => parcel.customer?.id === world.custOne));
    assert.ok(history.body.some((parcel) => parcel.trackingId === 'PP-AAAA1111BBBB'));
    assert.ok(history.body.some((parcel) => parcel.trackingId === 'PP-CCCC2222DDDD'));
  });

  it('returns full parcel detail with append-only timeline and payment rows', async () => {
    const admin = await provisionAndSignIn('admin-parcel-detail@parcel.test', USER_ROLES.ADMIN);

    const detail = await getJson<{
      parcel: AdminParcelRecord;
      timeline: Array<{ sequence: number; eventType: string; status?: string; toStatus: string; occurredAt: string }>;
      payments: AdminPaymentRecord[];
    }>(admin, `/parcels/${world.parcels[0].id}`);
    assert.equal(detail.status, 200);

    const { parcel, timeline, payments } = detail.body;
    assert.equal(parcel.trackingId, 'PP-AAAA1111BBBB');
    assert.equal(parcel.origin?.branchCode, 'DAC-01');
    assert.equal(parcel.destination?.branchCode, 'CGP-01');
    assert.equal(parcel.customer?.name, 'Customer One');
    // Internal booking fields are never exposed.
    assert.equal('clientRequestHash' in parcel, false);
    assert.equal('clientRequestId' in parcel, false);

    assert.equal(timeline.length, 3);
    assert.deepEqual(
      timeline.map((event) => event.sequence),
      [1, 2, 3],
    );
    assert.equal(timeline[0].eventType, 'BOOKED');
    assert.equal(timeline[2].toStatus, 'IN_TRANSIT');
    assert.ok(timeline[0].occurredAt.endsWith('Z'));

    assert.equal(payments.length, 1);
    assert.equal(payments[0].id, world.payments[0].id);
    assert.equal(payments[0].status, 'PAID');

    await expectAdminError(admin, `/parcels/${unknownId()}`, 404, 'NOT_FOUND');
    await expectAdminError(admin, '/parcels/not-an-id', 400, 'VALIDATION_ERROR');
  });

  it('exposes no parcel status-write endpoint (no lifecycle bypass)', async () => {
    const admin = await provisionAndSignIn('admin-parcel-readonly@parcel.test', USER_ROLES.ADMIN);

    // The oversight-cancel contract is blocked on Q-11 (open question), so no
    // such route is registered: any write attempt must fail, and the parcel
    // must be untouched.
    const cancel = await adminFetch(admin, `/parcels/${world.parcels[0].id}/cancel`, {
      method: 'POST',
      body: { reason: 'admin override' },
    });
    assert.equal(cancel.status, 404);

    const patch = await adminFetch(admin, `/parcels/${world.parcels[0].id}`, {
      method: 'PATCH',
      body: { status: 'DELIVERED' },
    });
    assert.equal(patch.status, 404);

    assert.equal(world.parcels[0].status, 'IN_TRANSIT');
  });

  // -------------------------------------------------------------------------
  // Payments (ADM-06)
  // -------------------------------------------------------------------------

  it('lists payments with kind/status/branch/date filters and pagination', async () => {
    const admin = await provisionAndSignIn('admin-payments@parcel.test', USER_ROLES.ADMIN);

    const all = await getJson<AdminPaymentRecord[]>(admin, '/payments');
    assert.equal(all.meta?.total, 4);

    const prepaid = await getJson<AdminPaymentRecord[]>(admin, '/payments?kind=PREPAID');
    assert.equal(prepaid.meta?.total, 3);

    const paid = await getJson<AdminPaymentRecord[]>(admin, '/payments?status=PAID');
    assert.equal(paid.meta?.total, 2);

    const codPaid = await getJson<AdminPaymentRecord[]>(
      admin,
      '/payments?kind=COD&status=PAID',
    );
    assert.equal(codPaid.body.length, 1);
    assert.equal(codPaid.body[0].amountCollectedPoisha, 20000);
    assert.equal(codPaid.body[0].branch?.branchCode, 'CGP-01');
    assert.equal(codPaid.body[0].collectedBy?.name, 'Operator One');
    assert.equal(codPaid.body[0].parcel?.trackingId, 'PP-EEEE3333FFFF');

    const byBranch = await getJson<AdminPaymentRecord[]>(
      admin,
      `/payments?branchId=${world.destination.id}`,
    );
    assert.equal(byBranch.meta?.total, 1);

    const ranged = await getJson<AdminPaymentRecord[]>(admin, '/payments?from=2026-12-04&to=2026-12-04');
    assert.equal(ranged.meta?.total, 1);
    assert.equal(ranged.body[0].id, world.payments[2].id);

    const paged = await getJson<AdminPaymentRecord[]>(admin, '/payments?page=2&limit=3');
    assert.equal(paged.body.length, 1);
    assert.equal(paged.meta?.page, 2);
    assert.equal(paged.meta?.limit, 3);
    assert.equal(paged.meta?.total, 4);
    assert.equal(paged.meta?.totalPages, 2);
    // An unbounded range echoes null bounds (all-time).
    assert.deepEqual((paged.meta as { period?: unknown }).period, { from: null, to: null });

    // Rows carry reconciliation references and never gateway credentials.
    const row = all.body.find((payment) => payment.id === world.payments[0].id);
    assert.equal(row?.transactionId, `TRX-${world.payments[0].id}`);
    assert.equal('idempotencyKey' in (row ?? {}), false);
    assert.equal('gatewayPageUrl' in (row ?? {}), false);
  });

  it('returns payment detail with its gateway event summary, read-only', async () => {
    const admin = await provisionAndSignIn('admin-payment-detail@parcel.test', USER_ROLES.ADMIN);

    const detail = await getJson<{
      payment: AdminPaymentRecord;
      events: AdminPaymentEventRecord[];
    }>(admin, `/payments/${world.payments[0].id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.payment.status, 'PAID');
    assert.equal(detail.body.payment.amountPoisha, 15000);
    assert.equal(detail.body.events.length, 1);
    assert.equal(detail.body.events[0].eventType, 'TRANSACTION_STATUS');
    assert.equal(detail.body.events[0].signatureValid, true);
    // The raw gateway payload is never returned.
    assert.equal('payload' in detail.body.events[0], false);

    await expectAdminError(admin, `/payments/${unknownId()}`, 404, 'NOT_FOUND');
  });

  it('has no payment write endpoints — status can never be set manually', async () => {
    const admin = await provisionAndSignIn('admin-payment-readonly@parcel.test', USER_ROLES.ADMIN);

    for (const method of ['PATCH', 'POST', 'DELETE'] as const) {
      const direct = await adminFetch(admin, `/payments/${world.payments[0].id}`, {
        method,
        body: { status: 'PAID' },
      });
      assert.equal(direct.status, 404, `${method} /payments/:id must not exist`);

      const refund = await adminFetch(admin, `/payments/${world.payments[0].id}/refund`, {
        method,
        body: { status: 'REFUNDED' },
      });
      assert.equal(refund.status, 404, `${method} /payments/:id/refund must not exist`);
    }

    // The underlying records are untouched (payments stay gateway-owned).
    const payment = world.payments.find((row) => row.id === world.payments[1].id);
    assert.equal(payment?.status, 'PENDING');
    assert.equal(payment?.paidAt, null);
  });
});
