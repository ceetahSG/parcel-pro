import { Suspense } from "react";
import type { Metadata } from "next";
import { AlertTriangle, GitBranch } from "lucide-react";
import { CsvExportButton } from "@/components/admin/csv-export-button";
import { PeriodFilter } from "@/components/admin/period-filter";
import { RefreshButton } from "@/components/admin/refresh-button";
import { BranchComparisonChart } from "@/components/admin/reports-charts";
import { ReportsNav } from "@/components/admin/reports-nav";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiClientError } from "@/lib/api-client";
import { serverApiRequest } from "@/lib/api-server";
import { requireServerAuth } from "@/lib/auth-server";
import { periodLabel } from "@/lib/admin-display";
import {
  formatSuccessRate,
  type BranchPerformanceRow,
} from "@/lib/reports-display";

export const metadata: Metadata = {
  title: "Branch Performance Reports",
};

interface BranchReportQuery {
  from?: string;
  to?: string;
}

interface BranchPerformanceResponse {
  period: { from: string | null; to: string | null };
  timezone: "Asia/Dhaka";
  branches: BranchPerformanceRow[];
}

async function BranchPerformanceContent({ query }: { query: BranchReportQuery }) {
  await requireServerAuth(["ADMIN"]);

  const params = new URLSearchParams();
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  const qs = params.toString();

  let data: BranchPerformanceResponse;
  try {
    const response = await serverApiRequest<BranchPerformanceResponse>(
      `/api/v1/admin/reports/branches${qs ? `?${qs}` : ""}`,
    );
    data = response.data;
  } catch (error) {
    const message =
      error instanceof ApiClientError
        ? errMessage(error)
        : "Couldn't load branch performance report.";
    return (
      <Alert variant="destructive">
        <AlertTriangle />
        <AlertTitle>Failed to load branch performance</AlertTitle>
        <AlertDescription className="space-y-3">
          <p>{message}</p>
          <RefreshButton />
        </AlertDescription>
      </Alert>
    );
  }

  const periodText = periodLabel(data.period);

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">
              Branch Performance Reports
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Attributed strictly from actual tracking history events ({periodText}, {data.timezone}) and live branch custody.
            </p>
          </div>
          <ReportsNav />
        </div>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          <PeriodFilter from={data.period.from} to={data.period.to} />
          <CsvExportButton
            endpointPath="/api/v1/admin/reports/branches/export"
            queryString={qs}
            filename="parcelpro-branch-performance.csv"
          />
        </div>
      </section>

      <BranchComparisonChart branches={data.branches} />

      <Card>
        <CardHeader>
          <CardTitle>Branch Operational Metrics</CardTitle>
          <CardDescription>
            Received, dispatched, delivered and failed counts come from tracking history in the selected window; &ldquo;Currently at branch&rdquo; reflects live custody.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {data.branches.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <GitBranch className="size-8 text-muted-foreground" />
              <p className="mt-3 text-sm font-medium">No branches found</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Branch</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Received</th>
                    <th className="px-4 py-3 text-right">Dispatched</th>
                    <th className="px-4 py-3 text-right">Delivered</th>
                    <th className="px-4 py-3 text-right">Failed</th>
                    <th className="px-4 py-3 text-right">At Branch Now</th>
                    <th className="px-4 py-3 text-right">Success Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.branches.map((row) => (
                    <tr key={row.branch.id} className="hover:bg-muted/30">
                      <td className="px-4 py-3">
                        <div className="font-medium">{row.branch.name}</div>
                        <div className="font-mono text-xs text-muted-foreground">
                          {row.branch.branchCode} · {row.branch.district}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          variant={row.branch.status === "ACTIVE" ? "secondary" : "outline"}
                        >
                          {row.branch.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{row.received}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{row.dispatched}</td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums">
                        {row.delivered}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {row.failedDeliveries}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {row.currentlyAtBranch}
                      </td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums">
                        {formatSuccessRate(row.deliverySuccessRate)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

const errMessage = (error: ApiClientError): string => error.message;

export default async function BranchPerformancePage({
  searchParams,
}: {
  searchParams: Promise<BranchReportQuery>;
}) {
  const query = await searchParams;

  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
      <BranchPerformanceContent query={query} />
    </Suspense>
  );
}
