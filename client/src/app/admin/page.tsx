import { Suspense } from "react";
import type { Metadata } from "next";
import type { LucideIcon } from "lucide-react";
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  CreditCard,
  GitBranch,
  Package,
  Truck,
  UserCog,
  Users,
  Wallet,
  XCircle,
} from "lucide-react";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { SummaryCard } from "@/components/dashboard/summary-card";
import { PeriodFilter } from "@/components/admin/period-filter";
import { RefreshButton } from "@/components/admin/refresh-button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiClientError } from "@/lib/api-client";
import { serverApiRequest } from "@/lib/api-server";
import { requireServerAuth } from "@/lib/auth-server";
import { roleLabel, type UserRole } from "@/lib/auth-types";
import {
  ADMIN_MONEY_CARDS,
  formatMoney,
  periodLabel,
  type AdminDashboardData,
  type AdminMoneyKey,
  type AdminUserListItem,
} from "@/lib/admin-display";
import {
  formatDhakaDate,
  parcelStatusLabel,
  parcelStatusTone,
  paymentStatusLabel,
  paymentStatusTone,
  failureReasonLabel,
} from "@/lib/parcel-display";
import { firstName } from "@/lib/user-display";

export const metadata: Metadata = {
  title: "Admin Dashboard",
};

/** Icons for the five money/attempt tiles rendered from ADMIN_MONEY_CARDS. */
const MONEY_ICONS: Record<AdminMoneyKey, LucideIcon> = {
  successfulPrepaidPayments: CheckCircle2,
  prepaidRevenuePoisha: Wallet,
  codCollectedPoisha: Banknote,
  pendingPrepaid: CreditCard,
  failedPayments: XCircle,
};

interface DashboardQuery {
  from?: string;
  to?: string;
}

async function AdminDashboardContent({ query }: { query: DashboardQuery }) {
  const { user } = await requireServerAuth(["ADMIN"]);

  const dashboardPath = `/api/v1/admin/dashboard${
    query.from || query.to
      ? `?${new URLSearchParams(
          Object.entries(query).filter(([, value]) => value) as [string, string][],
        ).toString()}`
      : ""
  }`;

  // Everything below is live — no value on this page is fabricated.
  const [dashboardResult, recentResult] = await Promise.allSettled([
    serverApiRequest<AdminDashboardData>(dashboardPath),
    serverApiRequest<AdminUserListItem[]>("/api/v1/admin/users?limit=5"),
  ]);

  const recentAccounts =
    recentResult.status === "fulfilled" ? recentResult.value.data : null;

  if (dashboardResult.status === "rejected") {
    const error = dashboardResult.reason;
    const message =
      error instanceof ApiClientError
        ? error.message
        : "Couldn't reach the admin API. Check your connection and try again.";
    const requestId = error instanceof ApiClientError ? error.requestId : undefined;
    return (
      <Alert variant="destructive">
        <AlertTriangle />
        <AlertTitle>Couldn&apos;t load the dashboard</AlertTitle>
        <AlertDescription className="space-y-3">
          <p>{message}</p>
          {requestId ? (
            <p className="text-xs opacity-80">Reference: {requestId}</p>
          ) : null}
          <RefreshButton />
        </AlertDescription>
      </Alert>
    );
  }

  const { data: dashboard } = dashboardResult.value;
  const { totals, breakdowns, period } = dashboard;
  const periodText = periodLabel(period);
  const hasActivity =
    totals.parcels > 0 ||
    totals.customers > 0 ||
    totals.successfulPrepaidPayments > 0 ||
    totals.codCollectedPoisha > 0;

  const statusCounts = new Map(
    breakdowns.parcelsByStatus.map((row) => [row.status, row.count]),
  );
  const nonZeroStatuses = breakdowns.parcelsByStatus.filter((row) => row.count > 0);

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">
              System overview — welcome, {firstName(user.name)}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Live aggregates from <span className="font-mono">GET /api/v1/admin/dashboard</span>{" "}
              · period: <span className="font-medium">{periodText}</span> ({period.timezone}).
              Point-in-time counts are all-time; parcel and money metrics follow the period.
            </p>
          </div>
          <Badge variant="secondary">{roleLabel(user.role)}</Badge>
        </div>
        <div className="mt-4">
          <PeriodFilter from={period.from} to={period.to} />
        </div>
      </section>

      <section aria-label="Account and parcel summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label="Total Customers"
          icon={Users}
          value={totals.customers}
          hint="Registered customer accounts"
        />
        <SummaryCard
          label="Total Operators"
          icon={UserCog}
          value={totals.operators}
          hint="Operator accounts across all branches"
        />
        <SummaryCard
          label="Active Branches"
          icon={GitBranch}
          value={totals.activeBranches}
          hint={`${totals.branches} branch${totals.branches === 1 ? "" : "es"} in total`}
        />
        <SummaryCard
          label="Total Parcels"
          icon={Package}
          value={totals.parcels}
          hint={`Booked ${periodText.toLowerCase()}`}
        />
      </section>

      <section aria-label="Payment summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {ADMIN_MONEY_CARDS.map((card) => (
          <SummaryCard
            key={card.key}
            label={card.label}
            icon={MONEY_ICONS[card.key]}
            value={
              card.key === "prepaidRevenuePoisha" || card.key === "codCollectedPoisha"
                ? formatMoney(totals[card.key])
                : totals[card.key]
            }
            hint={card.hint}
          />
        ))}
      </section>

      <section aria-label="Parcels by status" className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Parcels by status</CardTitle>
            <CardDescription>
              Current status of parcels booked {periodText.toLowerCase()} ·{" "}
              {totals.parcels} total
            </CardDescription>
          </CardHeader>
          <CardContent>
            {breakdowns.parcelsByStatus.length === 0 ? (
              <p className="text-sm text-muted-foreground">No parcel data.</p>
            ) : nonZeroStatuses.length === 0 ? (
              <div className="rounded-lg bg-muted/40 p-4 text-center">
                <Package aria-hidden className="mx-auto size-5 text-muted-foreground" />
                <p className="mt-2 text-sm font-medium">No parcels in this period</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Widen the date range to see historical bookings.
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {breakdowns.parcelsByStatus.map((row) => {
                  const count = statusCounts.get(row.status) ?? 0;
                  return (
                    <li
                      key={row.status}
                      className="flex items-center justify-between gap-3 text-sm"
                    >
                      <Badge variant={parcelStatusTone(row.status)}>
                        {parcelStatusLabel(row.status)}
                      </Badge>
                      <span
                        className={
                          count === 0
                            ? "text-muted-foreground/60"
                            : "font-medium tabular-nums"
                        }
                      >
                        {count}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Payments by outcome</CardTitle>
            <CardDescription>
              Attempts recorded {periodText.toLowerCase()} · gateway-owned, read-only
            </CardDescription>
          </CardHeader>
          <CardContent>
            {breakdowns.paymentsByOutcome.length === 0 ? (
              <div className="rounded-lg bg-muted/40 p-4 text-center">
                <CreditCard aria-hidden className="mx-auto size-5 text-muted-foreground" />
                <p className="mt-2 text-sm font-medium">No payment attempts</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Nothing was initiated in this period.
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {breakdowns.paymentsByOutcome.map((row) => (
                  <li
                    key={row.status}
                    className="flex flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    <Badge variant={paymentStatusTone(row.status)}>
                      {paymentStatusLabel(row.status)}
                    </Badge>
                    <span className="flex items-center gap-3 tabular-nums">
                      <span className="text-muted-foreground">{row.count}×</span>
                      <span className="font-medium">{formatMoney(row.amountPoisha)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      <section aria-label="COD and failure breakdowns" className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>COD collected by branch</CardTitle>
            <CardDescription>Successful cash collections {periodText.toLowerCase()}</CardDescription>
          </CardHeader>
          <CardContent>
            {breakdowns.codByBranch.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No COD was collected in this period.
              </p>
            ) : (
              <ul className="space-y-2">
                {breakdowns.codByBranch.map((row) => (
                  <li
                    key={row.branch?.id ?? "unknown"}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <span className="min-w-0 truncate">
                      {row.branch?.name ?? "Unknown branch"}
                      {row.branch?.branchCode ? (
                        <span className="ml-2 font-mono text-xs text-muted-foreground">
                          {row.branch.branchCode}
                        </span>
                      ) : null}
                    </span>
                    <span className="flex shrink-0 items-center gap-3 tabular-nums">
                      <span className="text-muted-foreground">{row.count}×</span>
                      <span className="font-medium">{formatMoney(row.amountPoisha)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Failed deliveries by reason</CardTitle>
            <CardDescription>
              Parcels currently in {parcelStatusLabel("DELIVERY_FAILED").toLowerCase()}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {breakdowns.failedByReason.length === 0 ? (
              <div className="rounded-lg bg-muted/40 p-4 text-center">
                <Truck aria-hidden className="mx-auto size-5 text-muted-foreground" />
                <p className="mt-2 text-sm font-medium">No failed deliveries</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Nothing is waiting for a retry.
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {breakdowns.failedByReason.map((row) => (
                  <li
                    key={row.reason ?? "unspecified"}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <span>{failureReasonLabel(row.reason ?? "OTHER")}</span>
                    <span className="font-medium tabular-nums">{row.count}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Recent accounts</CardTitle>
          <CardDescription>Newest user accounts, live from GET /api/v1/admin/users</CardDescription>
        </CardHeader>
        <CardContent>
          {recentAccounts && recentAccounts.length > 0 ? (
            <ul className="divide-y">
              {recentAccounts.map((account) => (
                <li
                  key={account.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{account.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{account.email}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {/* The API only ever returns a valid role (auth schema). */}
                    <Badge variant="outline">
                      {roleLabel(account.role as UserRole)}
                    </Badge>
                    <Badge
                      variant={
                        account.accountStatus === "ACTIVE"
                          ? "secondary"
                          : account.accountStatus === "SUSPENDED"
                            ? "destructive"
                            : "outline"
                      }
                    >
                      {account.accountStatus}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {formatDhakaDate(account.createdAt) ?? "—"}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No accounts found.</p>
          )}
        </CardContent>
      </Card>

      {!hasActivity ? (
        <Alert>
          <AlertTriangle />
          <AlertTitle>Nothing recorded yet</AlertTitle>
          <AlertDescription>
            No parcels, customers or collections match this period. Choose a wider range or
            check back after the first bookings.
          </AlertDescription>
        </Alert>
      ) : null}

      <QuickActions
        title="Management"
        actions={[
          {
            href: "/admin/branches",
            label: "Manage Branches",
            description: "List, create, edit and activate branches.",
            icon: GitBranch,
          },
          {
            href: "/admin/users",
            label: "Manage Users",
            description: "Search accounts, create operators, change status.",
            icon: Users,
          },
          {
            href: "/admin/parcels",
            label: "Oversight Parcels",
            description: "All-parcels search, detail and tracking history.",
            icon: Package,
          },
          {
            href: "/admin/payments",
            label: "Monitor Payments",
            description: "Prepaid attempts, COD collections, reconciliation.",
            icon: CreditCard,
          },
        ]}
      />
    </div>
  );
}

export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<DashboardQuery>;
}) {
  const query = await searchParams;

  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <div className="h-28 animate-pulse rounded-xl bg-muted" />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="h-28 animate-pulse rounded-xl bg-muted" />
            <div className="h-28 animate-pulse rounded-xl bg-muted" />
            <div className="h-28 animate-pulse rounded-xl bg-muted" />
            <div className="h-28 animate-pulse rounded-xl bg-muted" />
          </div>
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      }
    >
      <AdminDashboardContent query={query} />
    </Suspense>
  );
}
