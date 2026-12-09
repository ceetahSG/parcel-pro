import type { z } from 'zod';
import type { ParcelStatus } from '../../constants/index.js';
import { getAdminRepo, type ParcelStatusCount } from '../admin/admin.repo.js';
import { resolveAdminPeriod, zeroFilledStatusCounts } from '../admin/admin.service.js';
import {
  formatCsvRow,
  formatDhakaTimestampCsv,
  formatPoishaAsBdtCsv,
} from './csv.js';
import {
  getReportsRepo,
  setReportsRepoForTesting,
  type BookingsTrendPoint,
  type BranchPerformanceRow,
  type CollectionsTrendPoint,
  type ParcelReportFilter,
  type PaymentReportFilter,
} from './reports.repo.js';
import type {
  branchPerformanceQuerySchema,
  parcelReportExportQuerySchema,
  parcelReportQuerySchema,
  paymentReportExportQuerySchema,
  paymentReportQuerySchema,
} from './reports.validation.js';

export interface AnalyticsDashboardResponse {
  period: { from: string | null; to: string | null; timezone: 'Asia/Dhaka' };
  kpis: {
    totalParcelsBooked: number;
    deliveredParcels: number;
    failedDeliveryParcels: number;
    cancelledParcels: number;
    inTransitParcels: number;
    totalDeliveryChargesPoisha: number;
    successfulPrepaidPayments: number;
    prepaidRevenuePoisha: number;
    totalCodCollectedPoisha: number;
    pendingPaymentAttempts: number;
    failedPaymentAttempts: number;
    deliverySuccessRate: number | null;
    deliveryOutcomeDenominator: number;
  };
  charts: {
    parcelsByStatus: ParcelStatusCount[];
    bookingsTrend: BookingsTrendPoint[];
    collectionsTrend: CollectionsTrendPoint[];
    branchComparison: BranchPerformanceRow[];
  };
}

const getAnalyticsDashboard = async (input: {
  from?: string;
  to?: string;
}): Promise<AnalyticsDashboardResponse> => {
  const { label, bounds } = resolveAdminPeriod(input.from, input.to);
  const adminRepo = getAdminRepo();
  const reportsRepo = getReportsRepo();

  const [
    totalParcelsBooked,
    parcelsByStatus,
    totalDeliveryChargesPoisha,
    successfulPrepaidPayments,
    prepaidRevenuePoisha,
    totalCodCollectedPoisha,
    pendingPaymentAttempts,
    failedPaymentAttempts,
    bookingsTrend,
    collectionsTrend,
    branchComparison,
  ] = await Promise.all([
    adminRepo.countParcels(bounds),
    adminRepo.countParcelsByStatus(bounds),
    reportsRepo.sumParcelDeliveryCharges(bounds),
    adminRepo.countPaidPrepaid(bounds),
    adminRepo.sumPrepaidRevenue(bounds),
    adminRepo.sumCodCollected(bounds),
    adminRepo.countPendingPrepaid(bounds),
    adminRepo.countFailedPrepaid(bounds),
    reportsRepo.bookingsTrend(bounds),
    reportsRepo.collectionsTrend(bounds),
    reportsRepo.branchPerformance(bounds),
  ]);

  const filledStatuses = zeroFilledStatusCounts(parcelsByStatus);
  const countOf = (status: ParcelStatus): number =>
    filledStatuses.find((row) => row.status === status)?.count ?? 0;

  const deliveredParcels = countOf('DELIVERED');
  const failedDeliveryParcels = countOf('DELIVERY_FAILED');
  const cancelledParcels = countOf('CANCELLED');
  const inTransitParcels = countOf('IN_TRANSIT');
  const denominator = deliveredParcels + failedDeliveryParcels;
  const deliverySuccessRate =
    denominator > 0 ? Math.round((deliveredParcels / denominator) * 1000) / 10 : null;

  return {
    period: { from: label.from, to: label.to, timezone: 'Asia/Dhaka' },
    kpis: {
      totalParcelsBooked,
      deliveredParcels,
      failedDeliveryParcels,
      cancelledParcels,
      inTransitParcels,
      totalDeliveryChargesPoisha,
      successfulPrepaidPayments,
      prepaidRevenuePoisha,
      totalCodCollectedPoisha,
      pendingPaymentAttempts,
      failedPaymentAttempts,
      deliverySuccessRate,
      deliveryOutcomeDenominator: denominator,
    },
    charts: {
      parcelsByStatus: filledStatuses,
      bookingsTrend,
      collectionsTrend,
      branchComparison,
    },
  };
};

const toParcelFilter = (
  query: z.infer<typeof parcelReportQuerySchema> | z.infer<typeof parcelReportExportQuerySchema>,
) => {
  const { label, bounds } = resolveAdminPeriod(query.from, query.to);
  const sortRaw = query.sort ?? 'createdAt:desc';
  const [sortField, sortDir] = sortRaw.split(':') as [
    ParcelReportFilter['sortField'],
    ParcelReportFilter['sortDir'],
  ];

  return {
    label,
    filter: {
      period: bounds,
      status: query.status,
      paymentMethod: query.paymentMethod,
      paymentStatus: query.paymentStatus,
      originBranchId: query.originBranchId,
      destinationBranchId: query.destinationBranchId,
      search: query.search,
      sortField,
      sortDir,
    },
  };
};

const getParcelReport = async (query: z.infer<typeof parcelReportQuerySchema>) => {
  const { label, filter } = toParcelFilter(query);
  const result = await getReportsRepo().listParcelReport({
    ...filter,
    page: query.page,
    limit: query.limit,
  });

  return {
    items: result.items.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
    period: label,
    summary: {
      totalParcels: result.total,
      totalDeliveryChargesPoisha: result.totalDeliveryChargesPoisha,
    },
    meta: {
      page: query.page,
      limit: query.limit,
      total: result.total,
      totalPages: Math.max(1, Math.ceil(result.total / query.limit)),
    },
  };
};

const exportParcelReportCsv = async function* (
  query: z.infer<typeof parcelReportExportQuerySchema>,
): AsyncIterable<string> {
  const { filter } = toParcelFilter(query);
  yield formatCsvRow([
    'Tracking ID',
    'Booking Date (Asia/Dhaka)',
    'Origin Branch',
    'Destination Branch',
    'Parcel Status',
    'Payment Method',
    'Payment Status',
    'Delivery Charge (BDT)',
    'COD Product Amount (BDT)',
    'Total Due (BDT)',
  ]);

  for await (const chunk of getReportsRepo().streamParcelReport(filter)) {
    for (const row of chunk) {
      yield formatCsvRow([
        row.trackingId,
        formatDhakaTimestampCsv(row.createdAt),
        row.origin ? `${row.origin.branchCode} - ${row.origin.name}` : '',
        row.destination ? `${row.destination.branchCode} - ${row.destination.name}` : '',
        row.status,
        row.paymentMethod,
        row.paymentStatus,
        formatPoishaAsBdtCsv(row.deliveryFeePoisha),
        row.paymentMethod === 'COD' ? formatPoishaAsBdtCsv(row.codProductAmountPoisha) : '0.00',
        row.paymentMethod === 'COD' ? formatPoishaAsBdtCsv(row.totalDuePoisha) : formatPoishaAsBdtCsv(row.deliveryFeePoisha),
      ]);
    }
  }
};

const getBranchPerformanceReport = async (
  query: z.infer<typeof branchPerformanceQuerySchema>,
) => {
  const { label, bounds } = resolveAdminPeriod(query.from, query.to);
  const branches = await getReportsRepo().branchPerformance(bounds, query.branchId);
  return {
    period: label,
    timezone: 'Asia/Dhaka' as const,
    branches,
  };
};

const exportBranchPerformanceCsv = async function* (
  query: z.infer<typeof branchPerformanceQuerySchema>,
): AsyncIterable<string> {
  const { bounds } = resolveAdminPeriod(query.from, query.to);
  const branches = await getReportsRepo().branchPerformance(bounds, query.branchId);

  yield formatCsvRow([
    'Branch Code',
    'Branch Name',
    'District',
    'Branch Status',
    'Parcels Received',
    'Parcels Dispatched',
    'Parcels Delivered',
    'Failed Deliveries',
    'Currently At Branch',
    'Delivery Success Rate (%)',
  ]);

  for (const row of branches) {
    yield formatCsvRow([
      row.branch.branchCode,
      row.branch.name,
      row.branch.district,
      row.branch.status,
      row.received,
      row.dispatched,
      row.delivered,
      row.failedDeliveries,
      row.currentlyAtBranch,
      row.deliverySuccessRate !== null ? row.deliverySuccessRate.toFixed(1) : 'N/A',
    ]);
  }
};

const toPaymentFilter = (
  query: z.infer<typeof paymentReportQuerySchema> | z.infer<typeof paymentReportExportQuerySchema>,
): {
  label: { from: string | null; to: string | null };
  filter: Omit<PaymentReportFilter, 'page' | 'limit'>;
} => {
  const { label, bounds } = resolveAdminPeriod(query.from, query.to);
  return {
    label,
    filter: {
      period: bounds,
      kind: query.kind,
      method: query.method,
      status: query.status,
      branchId: query.branchId,
      search: query.search,
    },
  };
};

const getPaymentReport = async (query: z.infer<typeof paymentReportQuerySchema>) => {
  const { label, filter } = toPaymentFilter(query);
  const result = await getReportsRepo().listPaymentReport({
    ...filter,
    page: query.page,
    limit: query.limit,
  });

  return {
    items: result.items.map((row) => ({
      ...row,
      initiatedAt: row.initiatedAt ? row.initiatedAt.toISOString() : null,
      paidAt: row.paidAt ? row.paidAt.toISOString() : null,
      failedAt: row.failedAt ? row.failedAt.toISOString() : null,
      collectedAt: row.collectedAt ? row.collectedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    })),
    period: label,
    summary: result.summary,
    meta: {
      page: query.page,
      limit: query.limit,
      total: result.total,
      totalPages: Math.max(1, Math.ceil(result.total / query.limit)),
    },
  };
};

const exportPaymentReportCsv = async function* (
  query: z.infer<typeof paymentReportExportQuerySchema>,
): AsyncIterable<string> {
  const { filter } = toPaymentFilter(query);

  yield formatCsvRow([
    'Payment ID',
    'Tracking ID',
    'Kind',
    'Method',
    'Status',
    'Attempt #',
    'Amount (BDT)',
    'Amount Due (BDT)',
    'Cash Collected (BDT)',
    'Transaction Reference',
    'Bank Transaction ID',
    'Branch',
    'Created At (Asia/Dhaka)',
    'Paid / Collected At (Asia/Dhaka)',
  ]);

  for await (const chunk of getReportsRepo().streamPaymentReport(filter)) {
    for (const row of chunk) {
      yield formatCsvRow([
        row.id,
        row.trackingId ?? '',
        row.kind,
        row.method,
        row.status,
        row.attemptNo,
        formatPoishaAsBdtCsv(row.amountPoisha),
        formatPoishaAsBdtCsv(row.amountDuePoisha),
        row.amountCollectedPoisha !== null ? formatPoishaAsBdtCsv(row.amountCollectedPoisha) : '',
        row.transactionId ?? '',
        row.bankTransactionId ?? '',
        row.branch ? `${row.branch.branchCode} - ${row.branch.name}` : '',
        formatDhakaTimestampCsv(row.createdAt),
        formatDhakaTimestampCsv(row.paidAt ?? row.collectedAt),
      ]);
    }
  }
};

export const reportsService = {
  getAnalyticsDashboard,
  getParcelReport,
  exportParcelReportCsv,
  getBranchPerformanceReport,
  exportBranchPerformanceCsv,
  getPaymentReport,
  exportPaymentReportCsv,
};

export { setReportsRepoForTesting };
