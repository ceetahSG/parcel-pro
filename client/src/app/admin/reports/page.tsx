import { Suspense } from "react";
import type { Metadata } from "next";
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Clock,
  CreditCard,
  Package,
  Percent,
  Receipt,
  Truck,
  Wallet,
  XCircle,
} from "lucide-react";
import { PeriodFilter } from "@/components/admin/period-filter";
import { RefreshButton } from "@/components/admin/refresh-button";
import {
  BookingsTrendChart,
  BranchComparisonChart,
  CollectionsTrendChart,
  StatusDistributionChart,
} from "@/components/admin/reports-charts";
import { ReportsNav } from "@/components/admin/reports-nav";
import { SummaryCard } from "@/components/dashboard/summary-card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiClientError } from "@/lib/api-client";
import { serverApiRequest } from "@/lib/api-server";
import { requireServerAuth } from "@/lib/auth-server";
import { formatMoney, periodLabel } from "@/lib/admin-display";
import {
  formatSuccessRate,
  type AnalyticsDashboardData,
} from "@/lib/reports-display";

export const metadata: Metadata = {
  title: "Analytics & Reports",
};

interface AnalyticsQuery {
  from?: string;
  to?: string;
}

async function AnalyticsContent({ query }: { query: AnalyticsQuery }) {
  await requireServerAuth(["ADMIN"]);

  const params = new URLSearchParams();
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  const qs = params.toString();

  let data: AnalyticsDashboardData;
  try {
    const response = await serverApiRequest<AnalyticsDashboardData>(
      `/api/v1/admin/reports/analytics${qs ? `?${qs}` : ""}`,
    );
    data = response.data;
  } catch (error) {
    const message =
      error instanceof ApiClientError
        ? error.message
        : "Couldn't load analytics data. Please try again.";
    return (
      <Alert variant="destructive">
        <AlertTriangle />
        <AlertTitle>Analytics unavailable</AlertTitle>
        <AlertDescription className="space-y-3">
          <p>{message}</p>
          <RefreshButton />
        </AlertDescription>
      </Alert>
    );
  }

  const { period, kpis, charts } = data;
  const periodText = periodLabel(period);

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">
              Reports & Operational Analytics
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Period: <span className="font-medium text-foreground">{periodText}</span> ({period.timezone}) ·
              All figures are computed directly from parcel, payment and tracking history records.
            </p>
          </div>
          <ReportsNav />
        </div>
        <div className="mt-4">
          <PeriodFilter from={period.from} to={period.to} />
        </div>
      </section>

      <section aria-label="Parcel KPIs" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <SummaryCard
          label="Total Booked"
          icon={Package}
          value={kpis.totalParcelsBooked}
          hint={`Booked ${periodText.toLowerCase()}`}
        />
        <SummaryCard
          label="Delivered"
          icon={CheckCircle2}
          value={kpis.deliveredParcels}
          hint="Current status DELIVERED"
        />
        <SummaryCard
          label="In Transit"
          icon={Truck}
          value={kpis.inTransitParcels}
          hint="Currently between branches"
        />
        <SummaryCard
          label="Failed Delivery"
          icon={AlertTriangle}
          value={kpis.failedDeliveryParcels}
          hint="Awaiting retry / review"
        />
        <SummaryCard
          label="Cancelled"
          icon={XCircle}
          value={kpis.cancelledParcels}
          hint="Customer or admin cancelled"
        />
        <SummaryCard
          label="Success Rate"
          icon={Percent}
          value={formatSuccessRate(kpis.deliverySuccessRate)}
          hint={
            kpis.deliveryOutcomeDenominator > 0
              ? `${kpis.deliveredParcels} / ${kpis.deliveryOutcomeDenominator} delivery outcomes`
              : "No delivery outcomes yet"
          }
        />
      </section>

      <section aria-label="Financial KPIs" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <SummaryCard
          label="Delivery Charges"
          icon={Receipt}
          value={formatMoney(kpis.totalDeliveryChargesPoisha)}
          hint="Sum of booked delivery fees"
        />
        <SummaryCard
          label="Prepaid Revenue"
          icon={Wallet}
          value={formatMoney(kpis.prepaidRevenuePoisha)}
          hint={`${kpis.successfulPrepaidPayments} settled prepaid`}
        />
        <SummaryCard
          label="COD Collected"
          icon={Banknote}
          value={formatMoney(kpis.totalCodCollectedPoisha)}
          hint="Settled cash at delivery"
        />
        <SummaryCard
          label="Pending Attempts"
          icon={Clock}
          value={kpis.pendingPaymentAttempts}
          hint="Initiated or pending prepaid"
        />
        <SummaryCard
          label="Failed Attempts"
          icon={CreditCard}
          value={kpis.failedPaymentAttempts}
          hint="Excluded from collected money"
        />
      </section>

      <section aria-label="Analytics Charts" className="grid gap-4 lg:grid-cols-2">
        <BookingsTrendChart points={charts.bookingsTrend} />
        <StatusDistributionChart
          statuses={charts.parcelsByStatus}
          total={kpis.totalParcelsBooked}
        />
        <CollectionsTrendChart points={charts.collectionsTrend} />
        <BranchComparisonChart branches={charts.branchComparison} />
      </section>
    </div>
  );
}

export default async function AdminAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<AnalyticsQuery>;
}) {
  const query = await searchParams;

  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
      <AnalyticsContent query={query} />
    </Suspense>
  );
}
