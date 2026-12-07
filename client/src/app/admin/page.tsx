import { Suspense } from "react";
import type { Metadata } from "next";
import { GitBranch, Package, UserCog, Users } from "lucide-react";
import { EndpointPlaceholder } from "@/components/dashboard/endpoint-placeholder";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { SummaryCard } from "@/components/dashboard/summary-card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { serverApiRequest } from "@/lib/api-server";
import { requireServerAuth } from "@/lib/auth-server";
import { roleLabel, type AccountStatus, type UserRole } from "@/lib/auth-types";
import { firstName } from "@/lib/user-display";

export const metadata: Metadata = {
  title: "Admin Dashboard",
};

interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  accountStatus: AccountStatus;
  createdAt: string;
}

const countFromMeta = (meta: Record<string, unknown> | undefined): number | null =>
  meta && typeof meta.total === "number" ? meta.total : null;

const statusVariant = (status: AccountStatus): "secondary" | "destructive" | "outline" => {
  switch (status) {
    case "ACTIVE":
      return "secondary";
    case "SUSPENDED":
      return "destructive";
    default:
      return "outline";
  }
};

async function AdminDashboardContent() {
  const { user } = await requireServerAuth(["ADMIN"]);

  // All values below come from live endpoints — nothing is fabricated.
  // Total Parcels stays a documented placeholder: GET /api/v1/admin/dashboard
  // and GET /api/v1/admin/parcels are not built yet (docs/api-design.md §3.5).
  const [customersResult, operatorsResult, branchesResult, recentResult] =
    await Promise.allSettled([
      serverApiRequest<unknown[]>("/api/v1/admin/users?role=CUSTOMER&limit=1"),
      serverApiRequest<unknown[]>("/api/v1/admin/users?role=OPERATOR&limit=1"),
      serverApiRequest<unknown[]>("/api/v1/public/branches"),
      serverApiRequest<AdminUserRow[]>("/api/v1/admin/users?limit=5"),
    ]);

  const totalCustomers =
    customersResult.status === "fulfilled"
      ? countFromMeta(customersResult.value.meta) ?? customersResult.value.data.length
      : null;
  const totalOperators =
    operatorsResult.status === "fulfilled"
      ? countFromMeta(operatorsResult.value.meta) ?? operatorsResult.value.data.length
      : null;
  const totalBranches =
    branchesResult.status === "fulfilled" ? branchesResult.value.data.length : null;

  const recentAccounts =
    recentResult.status === "fulfilled" ? recentResult.value.data : null;
  const recentError =
    recentResult.status === "rejected"
      ? recentResult.reason instanceof Error
        ? recentResult.reason.message
        : "Could not load recent accounts."
      : null;

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">
              System overview — welcome, {firstName(user.name)}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Live totals from the API. No analytics are simulated.
            </p>
          </div>
          <Badge variant="secondary">{roleLabel(user.role)}</Badge>
        </div>
      </section>

      <section aria-label="System summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label="Total Parcels"
          icon={Package}
          value={null}
          hint="GET /api/v1/admin/dashboard not built yet (Phase 4)."
        />
        <SummaryCard
          label="Total Customers"
          icon={Users}
          value={totalCustomers}
          hint={
            totalCustomers !== null
              ? "From GET /api/v1/admin/users?role=CUSTOMER"
              : "Could not reach GET /api/v1/admin/users."
          }
        />
        <SummaryCard
          label="Total Operators"
          icon={UserCog}
          value={totalOperators}
          hint={
            totalOperators !== null
              ? "From GET /api/v1/admin/users?role=OPERATOR"
              : "Could not reach GET /api/v1/admin/users."
          }
        />
        <SummaryCard
          label="Total Branches"
          icon={GitBranch}
          value={totalBranches}
          hint={
            totalBranches !== null
              ? "From GET /api/v1/public/branches"
              : "Could not reach GET /api/v1/public/branches."
          }
        />
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Recent system activity</CardTitle>
          <CardDescription>
            Newest user accounts, live from GET /api/v1/admin/users. Parcel and payment
            events will appear here once those endpoints exist.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {recentError ? (
            <Alert variant="destructive">
              <AlertTitle>Could not load recent accounts</AlertTitle>
              <AlertDescription>{recentError}</AlertDescription>
            </Alert>
          ) : recentAccounts && recentAccounts.length > 0 ? (
            <ul className="divide-y">
              {recentAccounts.map((account) => (
                <li
                  key={account.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{account.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {account.email}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{roleLabel(account.role)}</Badge>
                    <Badge variant={statusVariant(account.accountStatus)}>
                      {account.accountStatus}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {new Date(account.createdAt).toLocaleDateString("en-GB")}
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

      <EndpointPlaceholder
        title="Parcel and payment oversight"
        description="All-parcels search, parcel detail and payment monitoring will be listed here."
        endpoint="GET /api/v1/admin/parcels"
        note="Contract exists in docs/api-design.md §3.5; not built yet (Stage 6 ships dashboards only)."
      />

      <QuickActions
        title="Management"
        actions={[
          {
            href: "/admin/branches",
            label: "Manage Branches",
            description: "Branch list, create and status controls (Phase 4 UI).",
            icon: GitBranch,
          },
          {
            href: "/admin/users",
            label: "Manage Users",
            description: "Search users and change account status (Phase 4 UI).",
            icon: Users,
          },
          {
            href: "/admin/parcels",
            label: "Manage Parcels",
            description: "Oversight and cancellation (Phase 4 UI).",
            icon: Package,
          },
        ]}
      />
    </div>
  );
}

export default function AdminDashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="h-28 animate-pulse rounded-xl bg-muted" />
          <div className="h-28 animate-pulse rounded-xl bg-muted" />
          <div className="h-28 animate-pulse rounded-xl bg-muted" />
          <div className="h-28 animate-pulse rounded-xl bg-muted" />
        </div>
      }
    >
      <AdminDashboardContent />
    </Suspense>
  );
}
