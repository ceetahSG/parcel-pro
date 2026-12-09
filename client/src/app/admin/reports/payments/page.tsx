import { Suspense } from "react";
import type { Metadata } from "next";
import { AlertTriangle } from "lucide-react";
import { PaymentReportBrowser } from "@/components/admin/payment-report-browser";
import { RefreshButton } from "@/components/admin/refresh-button";
import { ReportsNav } from "@/components/admin/reports-nav";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import type { AdminBranchListItem } from "@/lib/admin-display";
import { ApiClientError } from "@/lib/api-client";
import { serverApiRequest } from "@/lib/api-server";
import { requireServerAuth } from "@/lib/auth-server";
import {
  buildPaymentReportApiQuery,
  parsePaymentReportSearchParams,
  type PaymentReportMeta,
  type PaymentReportRow,
} from "@/lib/reports-display";

export const metadata: Metadata = {
  title: "Payment & COD Reports",
};

async function PaymentReportsContent({
  rawParams,
}: {
  rawParams: Record<string, string | undefined>;
}) {
  await requireServerAuth(["ADMIN"]);
  const state = parsePaymentReportSearchParams(rawParams);
  const apiQuery = buildPaymentReportApiQuery(state);

  const [reportResult, branchesResult] = await Promise.allSettled([
    serverApiRequest<PaymentReportRow[]>(
      `/api/v1/admin/reports/payments?${apiQuery}`,
    ),
    serverApiRequest<AdminBranchListItem[]>("/api/v1/admin/branches?limit=100"),
  ]);

  if (reportResult.status === "rejected") {
    const err = reportResult.reason;
    const message =
      err instanceof ApiClientError
        ? err.message
        : "Couldn't load payment report.";
    return (
      <Alert variant="destructive">
        <AlertTriangle />
        <AlertTitle>Failed to load payment report</AlertTitle>
        <AlertDescription className="space-y-3">
          <p>{message}</p>
          <RefreshButton />
        </AlertDescription>
      </Alert>
    );
  }

  const branches =
    branchesResult.status === "fulfilled" ? branchesResult.value.data : [];

  const meta = (reportResult.value.meta as PaymentReportMeta | undefined) ?? {
    page: state.page,
    limit: 20,
    total: 0,
    totalPages: 1,
    period: { from: state.from ?? null, to: state.to ?? null },
    summary: {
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
    },
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">
              Payment & COD Reports
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Prepaid SSLCommerz attempts and COD collections with integer-poisha totals. Failed/pending attempts are never counted as collected revenue.
            </p>
          </div>
          <ReportsNav />
        </div>
      </section>

      <PaymentReportBrowser
        items={reportResult.value.data}
        meta={meta}
        state={state}
        branches={branches}
      />
    </div>
  );
}

export default async function PaymentReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const rawParams = await searchParams;

  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
      <PaymentReportsContent rawParams={rawParams} />
    </Suspense>
  );
}
