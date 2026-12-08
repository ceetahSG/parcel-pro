import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  CircleCheck,
  Inbox,
  MapPin,
  PackageSearch,
  Send,
  Truck,
  Warehouse,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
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
import { ApiClientError } from "@/lib/api-client";
import { serverApiRequest } from "@/lib/api-server";
import { requireServerAuth } from "@/lib/auth-server";
import { roleLabel } from "@/lib/auth-types";
import { formatPoisha } from "@/lib/booking";
import {
  OPERATOR_STAT_CARDS,
  OPERATOR_VIEW_LABELS,
  type OperatorDashboard,
  type OperatorStatKey,
} from "@/lib/operator-display";
import { firstName } from "@/lib/user-display";

export const metadata: Metadata = {
  title: "Operator Dashboard",
};

const STAT_ICONS: Record<OperatorStatKey, LucideIcon> = {
  awaitingReception: PackageSearch,
  atBranchNow: Warehouse,
  readyToSend: Send,
  incoming: Inbox,
  outForDelivery: Truck,
  failed: AlertTriangle,
  delivered: CircleCheck,
};

function BranchInfoCard({ dashboard }: { dashboard: OperatorDashboard }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <MapPin className="size-4 text-muted-foreground" aria-hidden />
          <CardTitle>Assigned branch</CardTitle>
        </div>
        <CardDescription>
          Your branch scope comes from your account on the server — the client
          never chooses which branch&apos;s data to show.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-medium">{dashboard.branch.name}</p>
            <p className="text-sm text-muted-foreground">
              Every number and parcel below belongs to this branch only.
            </p>
          </div>
          <Badge variant="outline" className="font-mono">
            {dashboard.branch.code}
          </Badge>
        </div>
      </CardContent>
    </Card>
  );
}

function DashboardErrorState({ error }: { error: ApiClientError }) {
  const title =
    error.status === 403
      ? "Branch access unavailable"
      : error.status === 401
        ? "Session expired"
        : "Dashboard unavailable";

  return (
    <Alert variant="destructive">
      <MapPin />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="space-y-1">
        <p>{error.message}</p>
        <p>Reload the page to try again.</p>
        {error.requestId ? (
          <p className="text-xs opacity-80">Reference: {error.requestId}</p>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

async function OperatorDashboardContent() {
  const { user } = await requireServerAuth(["OPERATOR"]);

  let dashboard: OperatorDashboard;
  try {
    const { data } = await serverApiRequest<OperatorDashboard>(
      "/api/v1/operator/dashboard",
    );
    dashboard = data;
  } catch (error) {
    if (error instanceof ApiClientError) {
      return <DashboardErrorState error={error} />;
    }
    return (
      <Alert variant="destructive">
        <MapPin />
        <AlertTitle>Dashboard unavailable</AlertTitle>
        <AlertDescription>
          Couldn&apos;t reach the server. Reload the page to try again.
        </AlertDescription>
      </Alert>
    );
  }

  const { counts, period } = dashboard;
  const periodLabel =
    period.from === period.to
      ? period.from
      : `${period.from} → ${period.to}`;

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">
              Welcome back, {firstName(user.name)}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Branch-scoped operations overview for {dashboard.branch.name}.
            </p>
          </div>
          <Badge variant="secondary">{roleLabel(user.role)}</Badge>
        </div>
      </section>

      <BranchInfoCard dashboard={dashboard} />

      <section
        aria-label="Branch parcel summary"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        {OPERATOR_STAT_CARDS.map((card) => {
          const Icon = STAT_ICONS[card.key];
          return (
            <Link
              key={card.key}
              href={`/operator/parcels?view=${card.view}`}
              className="rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <SummaryCard
                label={card.label}
                icon={Icon}
                value={counts[card.key]}
                hint={`Opens “${OPERATOR_VIEW_LABELS[card.view]}”`}
              />
            </Link>
          );
        })}

        <Card size="sm" className="ring-1 ring-foreground/10">
          <CardContent className="px-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-muted-foreground">
                COD collected
              </p>
              <Wallet className="size-4 text-muted-foreground" aria-hidden />
            </div>
            <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">
              {formatPoisha(counts.codCollectedPoisha)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Paid at this branch · {periodLabel} ({period.timezone})
            </p>
          </CardContent>
        </Card>
      </section>

      <QuickActions
        actions={[
          {
            href: "/operator/parcels?view=awaiting_reception",
            label: "Receive incoming parcels",
            description:
              "Booked parcels at this branch waiting to be received at the counter.",
            icon: Inbox,
          },
          {
            href: "/operator/parcels?view=failed",
            label: "Retry failed deliveries",
            description:
              "Failed parcels held at this branch, ready for another attempt.",
            icon: Truck,
          },
          {
            href: "/operator/parcels",
            label: "Branch parcel queue",
            description:
              "Every branch view: incoming, at branch, out for delivery and more.",
            icon: Send,
          },
        ]}
      />
    </div>
  );
}

export default function OperatorDashboardPage() {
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
      <OperatorDashboardContent />
    </Suspense>
  );
}
