import { Suspense } from "react";
import type { Metadata } from "next";
import { AlertTriangle } from "lucide-react";
import { ParcelReportBrowser } from "@/components/admin/parcel-report-browser";
import { RefreshButton } from "@/components/admin/refresh-button";
import { ReportsNav } from "@/components/admin/reports-nav";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import type { AdminBranchListItem } from "@/lib/admin-display";
import { ApiClientError } from "@/lib/api-client";
import { serverApiRequest } from "@/lib/api-server";
import { requireServerAuth } from "@/lib/auth-server";
import {
  buildParcelReportApiQuery,
  parseParcelReportSearchParams,
  type ParcelReportMeta,
  type ParcelReportRow,
} from "@/lib/reports-display";

export const metadata: Metadata = {
  title: "Parcel Reports",
};

async function ParcelReportsContent({
  rawParams,
}: {
  rawParams: Record<string, string | undefined>;
}) {
  await requireServerAuth(["ADMIN"]);
  const state = parseParcelReportSearchParams(rawParams);
  const apiQuery = buildParcelReportApiQuery(state);

  const [reportResult, branchesResult] = await Promise.allSettled([
    serverApiRequest<ParcelReportRow[]>(
      `/api/v1/admin/reports/parcels?${apiQuery}`,
    ),
    serverApiRequest<AdminBranchListItem[]>("/api/v1/admin/branches?limit=100"),
  ]);

  if (reportResult.status === "rejected") {
    const err = reportResult.reason;
    const message =
      err instanceof ApiClientError
        ? err.message
        : "Couldn't load parcel report.";
    return (
      <Alert variant="destructive">
        <AlertTriangle />
        <AlertTitle>Failed to load parcel report</AlertTitle>
        <AlertDescription className="space-y-3">
          <p>{message}</p>
          <RefreshButton />
        </AlertDescription>
      </Alert>
    );
  }

  const branches =
    branchesResult.status === "fulfilled" ? branchesResult.value.data : [];

  const meta = (reportResult.value.meta as ParcelReportMeta | undefined) ?? {
    page: state.page,
    limit: 20,
    total: 0,
    totalPages: 1,
    period: { from: state.from ?? null, to: state.to ?? null },
    summary: { totalParcels: 0, totalDeliveryChargesPoisha: 0 },
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">Parcel Reports</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Filter by booking window, status, origin/destination branch, payment method or tracking ID.
            </p>
          </div>
          <ReportsNav />
        </div>
      </section>

      <ParcelReportBrowser
        items={reportResult.value.data}
        meta={meta}
        state={state}
        branches={branches}
      />
    </div>
  );
}

export default async function ParcelReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const rawParams = await searchParams;

  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
      <ParcelReportsContent rawParams={rawParams} />
    </Suspense>
  );
}
