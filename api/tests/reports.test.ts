import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it } from 'node:test';
import { memoryAdapter, type MemoryDB } from 'better-auth/adapters/memory';
import { Types } from 'mongoose';
import {
  PARCEL_STATUSES,
  TRACKING_EVENT_TYPES,
  USER_ROLES,
  type ParcelPaymentStatus,
  type ParcelStatus,
  type PaymentKind,
  type PaymentMethod,
  type PaymentStatus,
  type TrackingEventType,
} from '../src/constants/index.ts';
import type {
  AdminBranchRecord,
  AdminPeriod,
  AdminRepo,
} from '../src/modules/admin/admin.repo.ts';
import {
  formatCsvRow,
  formatPoishaAsBdtCsv,
  sanitizeCsvCell,
} from '../src/modules/reports/csv.ts';
import type {
  BranchPerformanceRow,
  ParcelReportRow,
  PaymentReportRow,
  PaymentReportSummary,
  ReportsRepo,
} from '../src/modules/reports/reports.repo.ts';
import { dhakaDateString } from '../src/utils/dhaka-period.ts';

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

interface FakeParcel {
  id: string;
  trackingId: string;
  createdAt: Date;
  status: ParcelStatus;
  paymentMethod: PaymentKind;
  paymentStatus: ParcelPaymentStatus;
  deliveryFeePoisha: number;
  codProductAmountPoisha: number;
  totalDuePoisha: number;
  originBranchId: string;
  destinationBranchId: string;
  currentBranchId: string | null;
}

interface FakePayment {
  id: string;
  parcelId: string;
  trackingId: string;
  kind: PaymentKind;
  method: PaymentMethod;
  status: PaymentStatus;
  amountPoisha: number;
  amountDuePoisha: number;
  amountCollectedPoisha: number | null;
  transactionId: string | null;
  bankTransactionId: string | null;
  refundReference: string | null;
  attemptNo: number;
  branchId: string | null;
  initiatedAt: Date | null;
  paidAt: Date | null;
  failedAt: Date | null;
  cancelledAt?: Date | null;
  collectedAt: Date | null;
  createdAt: Date;
}

interface FakeHistory {
  eventType: TrackingEventType;
  branchId: string | null;
  fromBranchId: string | null;
  occurredAt: Date;
}

interface FakeWorld {
  branches: Map<string, AdminBranchRecord>;
  parcels: FakeParcel[];
  payments: FakePayment[];
  histories: FakeHistory[];
}

const inPeriod = (date: Date | null | undefined, period: AdminPeriod): boolean => {
  if (!date) return false;
  if (period.from && date < period.from) return false;
  if (period.to && date > period.to) return false;
  return true;
};

/**
 * Mirror of `buildPaymentMatch` period semantics: money by `paidAt`,
 * pending by `initiatedAt`, failed by `failedAt`, cancelled by
 * `cancelledAt` — never attempt creation (business-workflows §13.1).
 */
const paymentOutcomeDate = (p: FakePayment): Date | null => {
  switch (p.status) {
    case 'PAID':
    case 'REFUND_PENDING':
    case 'REFUNDED':
      return p.paidAt;
    case 'INITIATED':
    case 'PENDING':
      return p.initiatedAt;
    case 'FAILED':
      return p.failedAt;
    case 'CANCELLED':
      return p.cancelledAt ?? null;
    default:
      return null;
  }
};

const createFakeAdminRepo = (world: FakeWorld): AdminRepo => {
  const unsupported = (): never => {
    throw new Error('Unexpected call in reports test');
  };

  return {
    countBranches: async (status) =>
      [...world.branches.values()].filter((b) => !status || b.status === status).length,
    countParcels: async (period) =>
      world.parcels.filter((p) => inPeriod(p.createdAt, period)).length,
    countParcelsByStatus: async (period) => {
      const counts = new Map<ParcelStatus, number>();
      for (const p of world.parcels) {
        if (inPeriod(p.createdAt, period)) {
          counts.set(p.status, (counts.get(p.status) ?? 0) + 1);
        }
      }
      return [...counts.entries()].map(([status, count]) => ({ status, count }));
    },
    countFailedDeliveriesByReason: async () => [],
    paymentsByOutcome: async () => [],
    countPaidPrepaid: async (period) =>
      world.payments.filter(
        (p) => p.kind === 'PREPAID' && p.status === 'PAID' && inPeriod(p.paidAt, period),
      ).length,
    sumPrepaidRevenue: async (period) =>
      world.payments
        .filter((p) => p.kind === 'PREPAID' && p.status === 'PAID' && inPeriod(p.paidAt, period))
        .reduce((sum, p) => sum + p.amountPoisha, 0),
    sumCodCollected: async (period) =>
      world.payments
        .filter((p) => p.kind === 'COD' && p.status === 'PAID' && inPeriod(p.paidAt, period))
        .reduce((sum, p) => sum + p.amountPoisha, 0),
    countPendingPrepaid: async (period) =>
      world.payments.filter(
        (p) =>
          p.kind === 'PREPAID' &&
          (p.status === 'INITIATED' || p.status === 'PENDING') &&
          inPeriod(p.initiatedAt, period),
      ).length,
    countFailedPrepaid: async (period) =>
      world.payments.filter(
        (p) => p.kind === 'PREPAID' && p.status === 'FAILED' && inPeriod(p.failedAt, period),
      ).length,
    codTotalsByBranch: async () => [],
    listBranches: unsupported,
    getBranch: unsupported,
    createBranch: unsupported,
    updateBranch: unsupported,
    setBranchStatus: unsupported,
    aggregateBranchParcels: unsupported,
    listParcels: unsupported,
    getParcel: unsupported,
    listParcelTimeline: unsupported,
    listParcelPayments: unsupported,
    listPayments: unsupported,
    getPayment: unsupported,
    listPaymentEvents: unsupported,
  };
};

const createFakeReportsRepo = (world: FakeWorld): ReportsRepo => {
  const toBranchRef = (id: string | null) => {
    if (!id) return null;
    const b = world.branches.get(id);
    return b ? { id: b.id, branchCode: b.branchCode, name: b.name, district: b.district } : null;
  };

  const toParcelRow = (p: FakeParcel): ParcelReportRow => ({
    id: p.id,
    trackingId: p.trackingId,
    createdAt: p.createdAt,
    status: p.status,
    paymentMethod: p.paymentMethod,
    paymentStatus: p.paymentStatus,
    deliveryFeePoisha: p.deliveryFeePoisha,
    codProductAmountPoisha: p.codProductAmountPoisha,
    totalDuePoisha: p.totalDuePoisha,
    origin: toBranchRef(p.originBranchId),
    destination: toBranchRef(p.destinationBranchId),
  });

  const filterParcels = (params: {
    period: AdminPeriod;
    status?: ParcelStatus;
    paymentMethod?: PaymentKind;
    paymentStatus?: ParcelPaymentStatus;
    originBranchId?: string;
    destinationBranchId?: string;
    search?: string;
    sortField: 'createdAt' | 'trackingId';
    sortDir: 'asc' | 'desc';
  }) => {
    const search = params.search?.toLowerCase();
    return world.parcels
      .filter((p) => inPeriod(p.createdAt, params.period))
      .filter((p) => (!params.status ? true : p.status === params.status))
      .filter((p) => (!params.paymentMethod ? true : p.paymentMethod === params.paymentMethod))
      .filter((p) => (!params.paymentStatus ? true : p.paymentStatus === params.paymentStatus))
      .filter((p) => (!params.originBranchId ? true : p.originBranchId === params.originBranchId))
      .filter((p) =>
        !params.destinationBranchId ? true : p.destinationBranchId === params.destinationBranchId,
      )
      .filter((p) => (!search ? true : p.trackingId.toLowerCase().includes(search)))
      .sort((a, b) => {
        const cmp =
          params.sortField === 'trackingId'
            ? a.trackingId.localeCompare(b.trackingId)
            : a.createdAt.getTime() - b.createdAt.getTime();
        return params.sortDir === 'asc' ? cmp : -cmp;
      });
  };

  const filterPayments = (params: {
    period: AdminPeriod;
    kind?: PaymentKind;
    method?: PaymentMethod;
    status?: PaymentStatus;
    branchId?: string;
    search?: string;
  }) => {
    const search = params.search?.toLowerCase();
    const hasPeriod = Boolean(params.period.from || params.period.to);
    return world.payments
      .filter((p) => (!hasPeriod ? true : inPeriod(paymentOutcomeDate(p), params.period)))
      .filter((p) => (!params.kind ? true : p.kind === params.kind))
      .filter((p) => (!params.method ? true : p.method === params.method))
      .filter((p) => (!params.status ? true : p.status === params.status))
      .filter((p) => (!params.branchId ? true : p.branchId === params.branchId))
      .filter((p) =>
        !search
          ? true
          : [p.transactionId, p.bankTransactionId, p.refundReference].some(
              (v) => v && v.toLowerCase().includes(search),
            ),
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  };

  const toPaymentRow = (p: FakePayment): PaymentReportRow => ({
    id: p.id,
    parcelId: p.parcelId,
    trackingId: p.trackingId,
    kind: p.kind,
    method: p.method,
    status: p.status,
    amountPoisha: p.amountPoisha,
    amountDuePoisha: p.amountDuePoisha,
    amountCollectedPoisha: p.amountCollectedPoisha,
    currency: 'BDT',
    transactionId: p.transactionId,
    bankTransactionId: p.bankTransactionId,
    refundReference: p.refundReference,
    attemptNo: p.attemptNo,
    branch: toBranchRef(p.branchId),
    initiatedAt: p.initiatedAt,
    paidAt: p.paidAt,
    failedAt: p.failedAt,
    collectedAt: p.collectedAt,
    createdAt: p.createdAt,
  });

  return {
    sumParcelDeliveryCharges: async (period) =>
      world.parcels
        .filter((p) => inPeriod(p.createdAt, period))
        .reduce((sum, p) => sum + p.deliveryFeePoisha, 0),

    bookingsTrend: async (period) => {
      const byDay = new Map<
        string,
        { booked: number; delivered: number; cancelled: number; deliveryChargesPoisha: number }
      >();
      for (const p of world.parcels) {
        if (!inPeriod(p.createdAt, period)) continue;
        const day = dhakaDateString(p.createdAt);
        const cur = byDay.get(day) ?? {
          booked: 0,
          delivered: 0,
          cancelled: 0,
          deliveryChargesPoisha: 0,
        };
        cur.booked += 1;
        if (p.status === PARCEL_STATUSES.DELIVERED) cur.delivered += 1;
        if (p.status === PARCEL_STATUSES.CANCELLED) cur.cancelled += 1;
        cur.deliveryChargesPoisha += p.deliveryFeePoisha;
        byDay.set(day, cur);
      }
      return [...byDay.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, val]) => ({ date, ...val }));
    },

    collectionsTrend: async (period) => {
      const byDay = new Map<
        string,
        { prepaidPoisha: number; codPoisha: number; prepaidCount: number; codCount: number }
      >();
      for (const p of world.payments) {
        if (p.status !== 'PAID' || !inPeriod(p.paidAt, period)) continue;
        const day = dhakaDateString(p.paidAt!);
        const cur = byDay.get(day) ?? {
          prepaidPoisha: 0,
          codPoisha: 0,
          prepaidCount: 0,
          codCount: 0,
        };
        if (p.kind === 'PREPAID') {
          cur.prepaidPoisha += p.amountPoisha;
          cur.prepaidCount += 1;
        } else {
          cur.codPoisha += p.amountPoisha;
          cur.codCount += 1;
        }
        byDay.set(day, cur);
      }
      return [...byDay.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, val]) => ({ date, ...val }));
    },

    listParcelReport: async (params) => {
      const matched = filterParcels(params);
      const start = (params.page - 1) * params.limit;
      return {
        items: matched.slice(start, start + params.limit).map(toParcelRow),
        total: matched.length,
        totalDeliveryChargesPoisha: matched.reduce((sum, p) => sum + p.deliveryFeePoisha, 0),
      };
    },

    streamParcelReport: async function* (params) {
      const matched = filterParcels(params);
      const chunkSize = 200;
      for (let i = 0; i < matched.length; i += chunkSize) {
        yield matched.slice(i, i + chunkSize).map(toParcelRow);
      }
    },

    branchPerformance: async (period, branchId) => {
      const branches = [...world.branches.values()]
        .filter((b) => (!branchId ? true : b.id === branchId))
        .sort((a, b) => a.branchCode.localeCompare(b.branchCode));

      return branches.map((branch): BranchPerformanceRow => {
        let received = 0;
        let dispatched = 0;
        let delivered = 0;
        let failedDeliveries = 0;

        for (const h of world.histories) {
          if (!inPeriod(h.occurredAt, period)) continue;
          const effectiveBranch =
            h.eventType === TRACKING_EVENT_TYPES.DISPATCHED
              ? (h.fromBranchId ?? h.branchId)
              : h.branchId;
          if (effectiveBranch !== branch.id) continue;

          if (
            h.eventType === TRACKING_EVENT_TYPES.RECEIVED_AT_ORIGIN ||
            h.eventType === TRACKING_EVENT_TYPES.RECEIVED_AT_DESTINATION
          ) {
            received += 1;
          } else if (h.eventType === TRACKING_EVENT_TYPES.DISPATCHED) {
            dispatched += 1;
          } else if (h.eventType === TRACKING_EVENT_TYPES.DELIVERED) {
            delivered += 1;
          } else if (h.eventType === TRACKING_EVENT_TYPES.DELIVERY_FAILED) {
            failedDeliveries += 1;
          }
        }

        const currentlyAtBranch = world.parcels.filter(
          (p) =>
            p.currentBranchId === branch.id &&
            (p.status === PARCEL_STATUSES.RECEIVED_AT_ORIGIN ||
              p.status === PARCEL_STATUSES.RECEIVED_AT_DESTINATION ||
              p.status === PARCEL_STATUSES.DELIVERY_FAILED),
        ).length;

        const outcomes = delivered + failedDeliveries;
        return {
          branch: {
            id: branch.id,
            branchCode: branch.branchCode,
            name: branch.name,
            district: branch.district,
            status: branch.status,
          },
          received,
          dispatched,
          delivered,
          failedDeliveries,
          currentlyAtBranch,
          deliverySuccessRate:
            outcomes > 0 ? Math.round((delivered / outcomes) * 1000) / 10 : null,
        };
      });
    },

    listPaymentReport: async (params) => {
      const matched = filterPayments(params);
      const summary: PaymentReportSummary = {
        prepaid: {
          paidCount: 0,
          paidAmountPoisha: 0,
          pendingCount: 0,
          pendingAmountPoisha: 0,
          failedCount: 0,
          failedAmountPoisha: 0,
          cancelledCount: 0,
          refundPendingCount: 0,
          refundedCount: 0,
        },
        cod: {
          paidCount: 0,
          paidAmountPoisha: 0,
          collectedCashPoisha: 0,
        },
        totalCollectedPoisha: 0,
      };

      for (const p of matched) {
        if (p.kind === 'PREPAID') {
          if (p.status === 'PAID') {
            summary.prepaid.paidCount += 1;
            summary.prepaid.paidAmountPoisha += p.amountPoisha;
          } else if (p.status === 'INITIATED' || p.status === 'PENDING') {
            summary.prepaid.pendingCount += 1;
            summary.prepaid.pendingAmountPoisha += p.amountPoisha;
          } else if (p.status === 'FAILED') {
            summary.prepaid.failedCount += 1;
            summary.prepaid.failedAmountPoisha += p.amountPoisha;
          } else if (p.status === 'CANCELLED') {
            summary.prepaid.cancelledCount += 1;
          } else if (p.status === 'REFUND_PENDING') {
            summary.prepaid.refundPendingCount += 1;
          } else if (p.status === 'REFUNDED') {
            summary.prepaid.refundedCount += 1;
          }
        } else if (p.kind === 'COD' && p.status === 'PAID') {
          summary.cod.paidCount += 1;
          summary.cod.paidAmountPoisha += p.amountPoisha;
          summary.cod.collectedCashPoisha += p.amountCollectedPoisha ?? 0;
        }
      }

      summary.totalCollectedPoisha =
        summary.prepaid.paidAmountPoisha + summary.cod.paidAmountPoisha;

      const start = (params.page - 1) * params.limit;
      return {
        items: matched.slice(start, start + params.limit).map(toPaymentRow),
        total: matched.length,
        summary,
      };
    },

    streamPaymentReport: async function* (params) {
      const matched = filterPayments(params);
      const chunkSize = 200;
      for (let i = 0; i < matched.length; i += chunkSize) {
        yield matched.slice(i, i + chunkSize).map(toPaymentRow);
      }
    },
  };
};

describe('CSV utilities & formula injection protection', () => {
  it('neutralizes formula prefixes and escapes commas/quotes', () => {
    assert.equal(sanitizeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
    assert.equal(sanitizeCsvCell('+1+1'), '"\'+1+1"');
    assert.equal(sanitizeCsvCell('-1+1'), '"\'-1+1"');
    assert.equal(sanitizeCsvCell('@SUM(A1:A2)'), '"\'@SUM(A1:A2)"');
    assert.equal(sanitizeCsvCell('  =HYPERLINK("x")'), '"\'  =HYPERLINK(""x"")"');
    assert.equal(sanitizeCsvCell('\t=1'), '"\'\t=1"');
    assert.equal(sanitizeCsvCell('Dhaka, BD'), '"Dhaka, BD"');
    assert.equal(sanitizeCsvCell('Plain Text'), 'Plain Text');
    assert.equal(formatPoishaAsBdtCsv(12550), '125.50');
    assert.equal(formatCsvRow(['PP-1', '=evil']), 'PP-1,"\'=evil"\r\n');
  });
});

describe('Admin Reports & Analytics API (Stage 15)', async () => {
  const { default: app } = await import('../src/app.ts');
  const { createAuthInstance, setAuthForTesting } = await import(
    '../src/modules/auth/auth.config.ts'
  );
  const { authService } = await import('../src/modules/auth/auth.service.ts');
  const { setAdminRepoForTesting } = await import('../src/modules/admin/admin.service.ts');
  const { setReportsRepoForTesting } = await import(
    '../src/modules/reports/reports.service.ts'
  );

  let server: Server;
  let baseUrl: string;
  let memoryDb: MemoryDB;
  let world: FakeWorld;
  let adminCookie: string;
  let customerCookie: string;
  let operatorCookie: string;

  const branchDhkId = new Types.ObjectId().toString();
  const branchCtgId = new Types.ObjectId().toString();

  const loginAs = async (email: string, password: string): Promise<string> => {
    const res = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(res.status, 200);
    return extractSessionCookie(res);
  };

  before(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  beforeEach(async () => {
    memoryDb = { user: [], session: [], account: [], verification: [] };
    const auth = createAuthInstance(null, undefined, {
      baseURL: 'http://localhost:3000',
      trustedOrigins: ['http://localhost:3000', baseUrl],
      databaseOverride: memoryAdapter(memoryDb),
    });
    setAuthForTesting(auth);

    world = {
      branches: new Map([
        [
          branchDhkId,
          {
            id: branchDhkId,
            branchCode: 'DHK-01',
            name: 'Dhaka Central',
            addressLine: 'Motijheel',
            district: 'Dhaka',
            area: 'Motijheel',
            phone: '+8801711111111',
            status: 'ACTIVE',
            createdAt: new Date('2026-12-01T00:00:00Z'),
            updatedAt: new Date('2026-12-01T00:00:00Z'),
          },
        ],
        [
          branchCtgId,
          {
            id: branchCtgId,
            branchCode: 'CTG-01',
            name: 'Chattogram Hub',
            addressLine: 'Agrabad',
            district: 'Chattogram',
            area: 'Agrabad',
            phone: '+8801811111111',
            status: 'ACTIVE',
            createdAt: new Date('2026-12-01T00:00:00Z'),
            updatedAt: new Date('2026-12-01T00:00:00Z'),
          },
        ],
      ]),
      parcels: [],
      payments: [],
      histories: [],
    };

    setAdminRepoForTesting(createFakeAdminRepo(world));
    setReportsRepoForTesting(createFakeReportsRepo(world));

    await authService.provisionUser({
      name: 'Admin User',
      email: 'admin@parcelpro.local',
      password: 'Password123!',
      role: USER_ROLES.ADMIN,
    });
    await authService.provisionUser({
      name: 'Customer User',
      email: 'customer@parcelpro.local',
      password: 'Password123!',
      role: USER_ROLES.CUSTOMER,
    });
    await authService.provisionUser({
      name: 'Operator User',
      email: 'operator@parcelpro.local',
      password: 'Password123!',
      role: USER_ROLES.OPERATOR,
      branchId: branchDhkId,
    });

    adminCookie = await loginAs('admin@parcelpro.local', 'Password123!');
    customerCookie = await loginAs('customer@parcelpro.local', 'Password123!');
    operatorCookie = await loginAs('operator@parcelpro.local', 'Password123!');
  });

  after(() => {
    setAdminRepoForTesting(null);
    setReportsRepoForTesting(null);
    setAuthForTesting(null);
    server.close();
  });

  it('rejects unauthenticated, customer, and operator requests on all reporting endpoints', async () => {
    const endpoints = [
      '/api/v1/admin/reports/analytics',
      '/api/v1/admin/reports/parcels',
      '/api/v1/admin/reports/parcels/export',
      '/api/v1/admin/reports/branches',
      '/api/v1/admin/reports/branches/export',
      '/api/v1/admin/reports/payments',
      '/api/v1/admin/reports/payments/export',
    ];

    for (const path of endpoints) {
      const unauth = await fetch(`${baseUrl}${path}`);
      assert.equal(unauth.status, 401);

      const asCustomer = await fetch(`${baseUrl}${path}`, {
        headers: { cookie: customerCookie },
      });
      assert.equal(asCustomer.status, 403);

      const asOperator = await fetch(`${baseUrl}${path}`, {
        headers: { cookie: operatorCookie },
      });
      assert.equal(asOperator.status, 403);
    }
  });

  it('handles empty datasets and rejects invalid date ranges', async () => {
    const emptyRes = await fetch(`${baseUrl}/api/v1/admin/reports/analytics`, {
      headers: { cookie: adminCookie },
    });
    assert.equal(emptyRes.status, 200);
    const emptyBody = await emptyRes.json();
    assert.equal(emptyBody.data.kpis.totalParcelsBooked, 0);
    assert.equal(emptyBody.data.kpis.deliverySuccessRate, null);
    assert.deepEqual(emptyBody.data.charts.bookingsTrend, []);

    const invalidRange = await fetch(
      `${baseUrl}/api/v1/admin/reports/analytics?from=2026-12-10&to=2026-12-05`,
      { headers: { cookie: adminCookie } },
    );
    assert.equal(invalidRange.status, 400);

    const impossibleDate = await fetch(
      `${baseUrl}/api/v1/admin/reports/parcels?from=2026-02-30`,
      { headers: { cookie: adminCookie } },
    );
    assert.equal(impossibleDate.status, 400);
  });

  it('computes analytics, branch performance, payment summaries (no double counting), and CSV exports accurately', async () => {
    const dec05 = new Date('2026-12-05T10:00:00+06:00');
    const dec08 = new Date('2026-12-08T14:00:00+06:00');

    const p1Id = new Types.ObjectId().toString();
    const p2Id = new Types.ObjectId().toString();
    const p3Id = new Types.ObjectId().toString();
    const p4Id = new Types.ObjectId().toString();

    world.parcels.push(
      {
        id: p1Id,
        trackingId: 'PP-AAAA1111BBBB',
        createdAt: dec05,
        status: 'DELIVERED',
        paymentMethod: 'PREPAID',
        paymentStatus: 'PAID',
        deliveryFeePoisha: 12000,
        codProductAmountPoisha: 0,
        totalDuePoisha: 12000,
        originBranchId: branchDhkId,
        destinationBranchId: branchCtgId,
        currentBranchId: branchCtgId,
      },
      {
        id: p2Id,
        trackingId: 'PP-CCCC2222DDDD',
        createdAt: dec08,
        status: 'DELIVERY_FAILED',
        paymentMethod: 'COD',
        paymentStatus: 'UNPAID',
        deliveryFeePoisha: 6000,
        codProductAmountPoisha: 50000,
        totalDuePoisha: 56000,
        originBranchId: branchDhkId,
        destinationBranchId: branchDhkId,
        currentBranchId: branchDhkId,
      },
      {
        id: p3Id,
        trackingId: 'PP-EEEE3333FFFF',
        createdAt: dec08,
        status: 'DELIVERED',
        paymentMethod: 'COD',
        paymentStatus: 'PAID',
        deliveryFeePoisha: 12000,
        codProductAmountPoisha: 30000,
        totalDuePoisha: 42000,
        originBranchId: branchDhkId,
        destinationBranchId: branchCtgId,
        currentBranchId: branchCtgId,
      },
      {
        id: p4Id,
        trackingId: 'PP-GGGG4444HHHH',
        createdAt: dec08,
        status: 'IN_TRANSIT',
        paymentMethod: 'PREPAID',
        paymentStatus: 'PENDING',
        deliveryFeePoisha: 8000,
        codProductAmountPoisha: 0,
        totalDuePoisha: 8000,
        originBranchId: branchCtgId,
        destinationBranchId: branchDhkId,
        currentBranchId: null,
      },
    );

    // P1 had a FAILED attempt #1 and a PAID attempt #2 -> only attempt #2 counts in revenue!
    world.payments.push(
      {
        id: new Types.ObjectId().toString(),
        parcelId: p1Id,
        trackingId: 'PP-AAAA1111BBBB',
        kind: 'PREPAID',
        method: 'SSLCOMMERZ',
        status: 'FAILED',
        amountPoisha: 12000,
        amountDuePoisha: 12000,
        amountCollectedPoisha: null,
        transactionId: 'PP-TXN-FAIL-1',
        bankTransactionId: null,
        refundReference: null,
        attemptNo: 1,
        branchId: null,
        initiatedAt: dec05,
        paidAt: null,
        failedAt: dec05,
        collectedAt: null,
        createdAt: dec05,
      },
      {
        id: new Types.ObjectId().toString(),
        parcelId: p1Id,
        trackingId: 'PP-AAAA1111BBBB',
        kind: 'PREPAID',
        method: 'SSLCOMMERZ',
        status: 'PAID',
        amountPoisha: 12000,
        amountDuePoisha: 12000,
        amountCollectedPoisha: null,
        transactionId: 'PP-TXN-PAID-1',
        bankTransactionId: 'BANK-111',
        refundReference: null,
        attemptNo: 2,
        branchId: null,
        initiatedAt: dec05,
        paidAt: dec05,
        failedAt: null,
        collectedAt: null,
        createdAt: dec05,
      },
      {
        id: new Types.ObjectId().toString(),
        parcelId: p3Id,
        trackingId: 'PP-EEEE3333FFFF',
        kind: 'COD',
        method: 'CASH',
        status: 'PAID',
        amountPoisha: 42000,
        amountDuePoisha: 42000,
        amountCollectedPoisha: 45000,
        transactionId: null,
        bankTransactionId: null,
        refundReference: null,
        attemptNo: 1,
        branchId: branchCtgId,
        initiatedAt: null,
        paidAt: dec08,
        failedAt: null,
        collectedAt: dec08,
        createdAt: dec08,
      },
      {
        id: new Types.ObjectId().toString(),
        parcelId: p4Id,
        trackingId: 'PP-GGGG4444HHHH',
        kind: 'PREPAID',
        method: 'SSLCOMMERZ',
        status: 'PENDING',
        amountPoisha: 8000,
        amountDuePoisha: 8000,
        amountCollectedPoisha: null,
        transactionId: 'PP-TXN-PEND-4',
        bankTransactionId: null,
        refundReference: null,
        attemptNo: 1,
        branchId: null,
        initiatedAt: dec08,
        paidAt: null,
        failedAt: null,
        collectedAt: null,
        createdAt: dec08,
      },
    );

    // Tracking history for branch performance attribution
    world.histories.push(
      {
        eventType: TRACKING_EVENT_TYPES.RECEIVED_AT_ORIGIN,
        branchId: branchDhkId,
        fromBranchId: null,
        occurredAt: dec05,
      },
      {
        eventType: TRACKING_EVENT_TYPES.DISPATCHED,
        branchId: branchDhkId,
        fromBranchId: branchDhkId,
        occurredAt: dec05,
      },
      {
        eventType: TRACKING_EVENT_TYPES.RECEIVED_AT_DESTINATION,
        branchId: branchCtgId,
        fromBranchId: null,
        occurredAt: dec05,
      },
      {
        eventType: TRACKING_EVENT_TYPES.DELIVERED,
        branchId: branchCtgId,
        fromBranchId: null,
        occurredAt: dec05,
      },
      {
        eventType: TRACKING_EVENT_TYPES.DELIVERY_FAILED,
        branchId: branchDhkId,
        fromBranchId: null,
        occurredAt: dec08,
      },
      {
        eventType: TRACKING_EVENT_TYPES.DELIVERED,
        branchId: branchCtgId,
        fromBranchId: null,
        occurredAt: dec08,
      },
    );

    // 1. Analytics all-time
    const analyticsRes = await fetch(`${baseUrl}/api/v1/admin/reports/analytics`, {
      headers: { cookie: adminCookie },
    });
    assert.equal(analyticsRes.status, 200);
    const analytics = (await analyticsRes.json()).data;
    assert.equal(analytics.kpis.totalParcelsBooked, 4);
    assert.equal(analytics.kpis.deliveredParcels, 2);
    assert.equal(analytics.kpis.failedDeliveryParcels, 1);
    assert.equal(analytics.kpis.inTransitParcels, 1);
    assert.equal(analytics.kpis.totalDeliveryChargesPoisha, 38000);
    assert.equal(analytics.kpis.prepaidRevenuePoisha, 12000);
    assert.equal(analytics.kpis.totalCodCollectedPoisha, 42000);
    assert.equal(analytics.kpis.pendingPaymentAttempts, 1);
    assert.equal(analytics.kpis.failedPaymentAttempts, 1);
    assert.equal(analytics.kpis.deliverySuccessRate, 66.7);

    // 2. Date-range filter (Dec 08 only)
    const dec08AnalyticsRes = await fetch(
      `${baseUrl}/api/v1/admin/reports/analytics?from=2026-12-08&to=2026-12-08`,
      { headers: { cookie: adminCookie } },
    );
    const dec08Analytics = (await dec08AnalyticsRes.json()).data;
    assert.equal(dec08Analytics.kpis.totalParcelsBooked, 3);
    assert.equal(dec08Analytics.kpis.prepaidRevenuePoisha, 0);
    assert.equal(dec08Analytics.kpis.totalCodCollectedPoisha, 42000);

    // 3. Branch performance
    const branchRes = await fetch(`${baseUrl}/api/v1/admin/reports/branches`, {
      headers: { cookie: adminCookie },
    });
    const branchData = (await branchRes.json()).data;
    const dhk = branchData.branches.find(
      (b: BranchPerformanceRow) => b.branch.branchCode === 'DHK-01',
    );
    const ctg = branchData.branches.find(
      (b: BranchPerformanceRow) => b.branch.branchCode === 'CTG-01',
    );
    assert.equal(dhk.received, 1);
    assert.equal(dhk.dispatched, 1);
    assert.equal(dhk.delivered, 0);
    assert.equal(dhk.failedDeliveries, 1);
    assert.equal(dhk.currentlyAtBranch, 1); // p2 is DELIVERY_FAILED at DHK
    assert.equal(dhk.deliverySuccessRate, 0);

    assert.equal(ctg.received, 1);
    assert.equal(ctg.dispatched, 0);
    assert.equal(ctg.delivered, 2);
    assert.equal(ctg.failedDeliveries, 0);
    assert.equal(ctg.currentlyAtBranch, 0); // DELIVERED parcels are not in custody
    assert.equal(ctg.deliverySuccessRate, 100);

    // 4. Payment report summary & transaction search
    const payRes = await fetch(
      `${baseUrl}/api/v1/admin/reports/payments?search=BANK-111`,
      { headers: { cookie: adminCookie } },
    );
    const payBody = await payRes.json();
    assert.equal(payBody.data.length, 1);
    assert.equal(payBody.data[0].transactionId, 'PP-TXN-PAID-1');
    assert.equal(payBody.meta.summary.totalCollectedPoisha, 12000);

    // All payments summary: failed 12000 and pending 8000 are NOT included in totalCollectedPoisha
    const allPayRes = await fetch(`${baseUrl}/api/v1/admin/reports/payments`, {
      headers: { cookie: adminCookie },
    });
    const allPayBody = await allPayRes.json();
    assert.equal(allPayBody.meta.summary.prepaid.paidAmountPoisha, 12000);
    assert.equal(allPayBody.meta.summary.prepaid.failedAmountPoisha, 12000);
    assert.equal(allPayBody.meta.summary.prepaid.pendingAmountPoisha, 8000);
    assert.equal(allPayBody.meta.summary.cod.paidAmountPoisha, 42000);
    assert.equal(allPayBody.meta.summary.totalCollectedPoisha, 54000);

    // 5. Parcel report filters + CSV export consistency
    const parcelFilterRes = await fetch(
      `${baseUrl}/api/v1/admin/reports/parcels?status=DELIVERED&destinationBranchId=${branchCtgId}`,
      { headers: { cookie: adminCookie } },
    );
    const parcelFilterBody = await parcelFilterRes.json();
    assert.equal(parcelFilterBody.data.length, 2);

    const parcelCsvRes = await fetch(
      `${baseUrl}/api/v1/admin/reports/parcels/export?status=DELIVERED&destinationBranchId=${branchCtgId}`,
      { headers: { cookie: adminCookie } },
    );
    assert.equal(parcelCsvRes.status, 200);
    assert.match(parcelCsvRes.headers.get('content-type') ?? '', /text\/csv/);
    const csvText = await parcelCsvRes.text();
    const lines = csvText.trim().split('\r\n');
    assert.equal(lines.length, 3); // 1 header + 2 matching DELIVERED rows
    assert.ok(lines[0].includes('Tracking ID'));
    assert.ok(csvText.includes('PP-AAAA1111BBBB'));
    assert.ok(csvText.includes('PP-EEEE3333FFFF'));
    assert.ok(!csvText.includes('PP-CCCC2222DDDD'));
  });

  it('filters payments by outcome timestamp so the report agrees with the dashboard', async () => {
    // beforeEach gives this test a fresh world — create the two parcels the
    // attempts below belong to.
    const prepaidParcelId = new Types.ObjectId().toString();
    const codParcelId = new Types.ObjectId().toString();
    world.parcels.push(
      {
        id: prepaidParcelId,
        trackingId: 'PP-AAAA1111BBBB',
        createdAt: new Date('2026-11-30T09:00:00+06:00'),
        status: 'DELIVERED',
        paymentMethod: 'PREPAID',
        paymentStatus: 'PAID',
        deliveryFeePoisha: 12000,
        codProductAmountPoisha: 0,
        totalDuePoisha: 12000,
        originBranchId: branchDhkId,
        destinationBranchId: branchCtgId,
        currentBranchId: branchCtgId,
      },
      {
        id: codParcelId,
        trackingId: 'PP-EEEE3333FFFF',
        createdAt: new Date('2026-12-01T09:00:00+06:00'),
        status: 'DELIVERED',
        paymentMethod: 'COD',
        paymentStatus: 'PAID',
        deliveryFeePoisha: 6000,
        codProductAmountPoisha: 3000,
        totalDuePoisha: 9000,
        originBranchId: branchDhkId,
        destinationBranchId: branchCtgId,
        currentBranchId: branchCtgId,
      },
    );

    // 1) Created before the window but settled inside it -> counted.
    world.payments.push({
      id: new Types.ObjectId().toString(),
      parcelId: prepaidParcelId,
      trackingId: 'PP-AAAA1111BBBB',
      kind: 'PREPAID',
      method: 'SSLCOMMERZ',
      status: 'PAID',
      amountPoisha: 5000,
      amountDuePoisha: 5000,
      amountCollectedPoisha: null,
      transactionId: 'PP-TXN-EARLY-1',
      bankTransactionId: 'BANK-EARLY-1',
      refundReference: null,
      attemptNo: 3,
      branchId: null,
      initiatedAt: new Date('2026-11-30T09:00:00+06:00'),
      paidAt: new Date('2026-12-05T09:00:00+06:00'),
      failedAt: null,
      collectedAt: null,
      createdAt: new Date('2026-11-30T09:00:00+06:00'),
    });
    // 2) Created inside the window but settled after it -> excluded.
    world.payments.push({
      id: new Types.ObjectId().toString(),
      parcelId: prepaidParcelId,
      trackingId: 'PP-AAAA1111BBBB',
      kind: 'PREPAID',
      method: 'SSLCOMMERZ',
      status: 'PAID',
      amountPoisha: 7000,
      amountDuePoisha: 7000,
      amountCollectedPoisha: null,
      transactionId: 'PP-TXN-LATE-2',
      bankTransactionId: 'BANK-LATE-2',
      refundReference: null,
      attemptNo: 4,
      branchId: null,
      initiatedAt: new Date('2026-12-06T09:00:00+06:00'),
      paidAt: new Date('2026-12-10T09:00:00+06:00'),
      failedAt: null,
      collectedAt: null,
      createdAt: new Date('2026-12-06T09:00:00+06:00'),
    });
    // 3) Pending attempt initiated inside the window -> counted as pending.
    world.payments.push({
      id: new Types.ObjectId().toString(),
      parcelId: prepaidParcelId,
      trackingId: 'PP-AAAA1111BBBB',
      kind: 'PREPAID',
      method: 'SSLCOMMERZ',
      status: 'PENDING',
      amountPoisha: 3000,
      amountDuePoisha: 3000,
      amountCollectedPoisha: null,
      transactionId: 'PP-TXN-PEND-3',
      bankTransactionId: null,
      refundReference: null,
      attemptNo: 5,
      branchId: null,
      initiatedAt: new Date('2026-12-06T10:00:00+06:00'),
      paidAt: null,
      failedAt: null,
      collectedAt: null,
      createdAt: new Date('2026-12-06T10:00:00+06:00'),
    });
    // 4) COD collected inside the window -> counted as COD collected.
    world.payments.push({
      id: new Types.ObjectId().toString(),
      parcelId: codParcelId,
      trackingId: 'PP-EEEE3333FFFF',
      kind: 'COD',
      method: 'CASH',
      status: 'PAID',
      amountPoisha: 9000,
      amountDuePoisha: 9000,
      amountCollectedPoisha: 9000,
      transactionId: null,
      bankTransactionId: null,
      refundReference: null,
      attemptNo: 1,
      branchId: branchCtgId,
      initiatedAt: null,
      paidAt: new Date('2026-12-07T11:00:00+06:00'),
      failedAt: null,
      collectedAt: new Date('2026-12-07T11:00:00+06:00'),
      createdAt: new Date('2026-12-07T11:00:00+06:00'),
    });
    // 5) Failed attempt inside the window -> counted as failed, never as money.
    world.payments.push({
      id: new Types.ObjectId().toString(),
      parcelId: prepaidParcelId,
      trackingId: 'PP-AAAA1111BBBB',
      kind: 'PREPAID',
      method: 'SSLCOMMERZ',
      status: 'FAILED',
      amountPoisha: 2000,
      amountDuePoisha: 2000,
      amountCollectedPoisha: null,
      transactionId: 'PP-TXN-FAIL-5',
      bankTransactionId: null,
      refundReference: null,
      attemptNo: 6,
      branchId: null,
      initiatedAt: new Date('2026-12-04T09:00:00+06:00'),
      paidAt: null,
      failedAt: new Date('2026-12-04T09:05:00+06:00'),
      collectedAt: null,
      createdAt: new Date('2026-12-04T09:00:00+06:00'),
    });
    // 6) Pending attempt initiated after the window -> outside it.
    world.payments.push({
      id: new Types.ObjectId().toString(),
      parcelId: prepaidParcelId,
      trackingId: 'PP-AAAA1111BBBB',
      kind: 'PREPAID',
      method: 'SSLCOMMERZ',
      status: 'PENDING',
      amountPoisha: 4000,
      amountDuePoisha: 4000,
      amountCollectedPoisha: null,
      transactionId: 'PP-TXN-PEND-6',
      bankTransactionId: null,
      refundReference: null,
      attemptNo: 7,
      branchId: null,
      initiatedAt: new Date('2026-12-09T09:00:00+06:00'),
      paidAt: null,
      failedAt: null,
      collectedAt: null,
      createdAt: new Date('2026-12-09T09:00:00+06:00'),
    });

    const reportRes = await fetch(
      `${baseUrl}/api/v1/admin/reports/payments?from=2026-12-01&to=2026-12-07`,
      { headers: { cookie: adminCookie } },
    );
    assert.equal(reportRes.status, 200);
    const reportBody = await reportRes.json();
    assert.equal(reportBody.meta.period.from, '2026-12-01');
    const summary = reportBody.meta.summary;

    // Window Dec 1-7: EARLY-1 settled dec05 (created nov30) counts; LATE-2
    // (created dec06, settled dec10) and PEND-6 (initiated dec09) do not;
    // COD collected dec07 counts; the dec04 failure counts as failed only.
    assert.equal(summary.prepaid.paidCount, 1);
    assert.equal(summary.prepaid.paidAmountPoisha, 5000);
    assert.equal(summary.prepaid.pendingCount, 1);
    assert.equal(summary.prepaid.pendingAmountPoisha, 3000);
    assert.equal(summary.prepaid.failedCount, 1);
    assert.equal(summary.prepaid.failedAmountPoisha, 2000);
    assert.equal(summary.cod.paidCount, 1);
    assert.equal(summary.cod.paidAmountPoisha, 9000);
    assert.equal(summary.totalCollectedPoisha, 14000); // failed/pending excluded

    // The same window on the admin dashboard must produce the same numbers.
    const dashRes = await fetch(
      `${baseUrl}/api/v1/admin/dashboard?from=2026-12-01&to=2026-12-07`,
      { headers: { cookie: adminCookie } },
    );
    assert.equal(dashRes.status, 200);
    const totals = (await dashRes.json()).data.totals;
    assert.equal(totals.prepaidRevenuePoisha, summary.prepaid.paidAmountPoisha);
    assert.equal(totals.codCollectedPoisha, summary.cod.paidAmountPoisha);
    assert.equal(totals.successfulPrepaidPayments, summary.prepaid.paidCount);
    assert.equal(totals.pendingPrepaid, summary.prepaid.pendingCount);
    assert.equal(totals.failedPayments, summary.prepaid.failedCount);

    // A later window sees exactly the attempts whose outcomes fall in it.
    const laterRes = await fetch(
      `${baseUrl}/api/v1/admin/reports/payments?from=2026-12-08&to=2026-12-12`,
      { headers: { cookie: adminCookie } },
    );
    const laterBody = await laterRes.json();
    assert.equal(laterBody.meta.summary.prepaid.paidAmountPoisha, 7000); // LATE-2
    assert.equal(laterBody.meta.summary.prepaid.pendingAmountPoisha, 4000); // PEND-6
    assert.equal(laterBody.meta.summary.cod.paidAmountPoisha, 0); // dec07 COD is outside

    // CSV export honours the exact same window as the list.
    const csvRes = await fetch(
      `${baseUrl}/api/v1/admin/reports/payments/export?from=2026-12-01&to=2026-12-07`,
      { headers: { cookie: adminCookie } },
    );
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('PP-TXN-EARLY-1')); // settled inside the window
    assert.ok(csvText.includes('PP-TXN-FAIL-5')); // failed inside the window
    assert.ok(!csvText.includes('PP-TXN-LATE-2')); // settled after the window
    assert.ok(!csvText.includes('PP-TXN-PEND-6')); // initiated after the window
  });

  it('handles pagination and large 5,000-row report & CSV streaming efficiently', async () => {
    const baseDate = new Date('2026-12-06T12:00:00Z');
    for (let i = 0; i < 5000; i += 1) {
      world.parcels.push({
        id: `p-${i}`,
        trackingId: `PP-${String(i).padStart(12, '0')}`,
        createdAt: new Date(baseDate.getTime() + i * 1000),
        status: i % 2 === 0 ? 'DELIVERED' : 'BOOKED',
        paymentMethod: 'PREPAID',
        paymentStatus: 'PAID',
        deliveryFeePoisha: 6000,
        codProductAmountPoisha: 0,
        totalDuePoisha: 6000,
        originBranchId: branchDhkId,
        destinationBranchId: branchCtgId,
        currentBranchId: null,
      });
    }

    const start = performance.now();
    const pageRes = await fetch(
      `${baseUrl}/api/v1/admin/reports/parcels?page=3&limit=50`,
      { headers: { cookie: adminCookie } },
    );
    assert.equal(pageRes.status, 200);
    const pageBody = await pageRes.json();
    assert.equal(pageBody.data.length, 50);
    assert.equal(pageBody.meta.total, 5000);
    assert.equal(pageBody.meta.totalPages, 100);

    const exportRes = await fetch(
      `${baseUrl}/api/v1/admin/reports/parcels/export`,
      { headers: { cookie: adminCookie } },
    );
    assert.equal(exportRes.status, 200);
    const csv = await exportRes.text();
    const rowCount = csv.trim().split('\r\n').length;
    assert.equal(rowCount, 5001);

    const elapsedMs = performance.now() - start;
    assert.ok(elapsedMs < 3000, `Expected < 3000ms, took ${elapsedMs.toFixed(1)}ms`);
  });
});
