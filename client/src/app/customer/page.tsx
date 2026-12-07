import { Suspense } from "react";
import type { Metadata } from "next";
import { CircleCheck, Clock, Package, Search, Truck } from "lucide-react";
import { EndpointPlaceholder } from "@/components/dashboard/endpoint-placeholder";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { SummaryCard } from "@/components/dashboard/summary-card";
import { Badge } from "@/components/ui/badge";
import { requireServerAuth } from "@/lib/auth-server";
import { roleLabel } from "@/lib/auth-types";
import { firstName } from "@/lib/user-display";

export const metadata: Metadata = {
  title: "Customer Dashboard",
};

const PARCEL_ENDPOINT_HINT = "Parcel API not available yet (Phase 2).";

async function CustomerDashboardContent() {
  const { user } = await requireServerAuth(["CUSTOMER"]);

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">
              Welcome back, {firstName(user.name)}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              An overview of your parcels, plus shortcuts to the things you do most.
            </p>
          </div>
          <Badge variant="secondary">{roleLabel(user.role)}</Badge>
        </div>
      </section>

      <section aria-label="Parcel summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label="Total Parcels"
          icon={Package}
          value={null}
          hint={PARCEL_ENDPOINT_HINT}
        />
        <SummaryCard label="Pending" icon={Clock} value={null} hint={PARCEL_ENDPOINT_HINT} />
        <SummaryCard
          label="In Transit"
          icon={Truck}
          value={null}
          hint={PARCEL_ENDPOINT_HINT}
        />
        <SummaryCard
          label="Delivered"
          icon={CircleCheck}
          value={null}
          hint={PARCEL_ENDPOINT_HINT}
        />
      </section>

      <EndpointPlaceholder
        title="Recent parcels"
        description="Your latest bookings and their current statuses will appear here as a list."
        endpoint="GET /api/v1/parcels"
        note="Contract exists in docs/api-design.md §3.3 but the endpoint is not built yet. Stage 6 ships dashboards only — no fabricated parcel data is shown."
      />

      <QuickActions
        actions={[
          {
            href: "/customer/book",
            label: "Book a Parcel",
            description: "Send a new parcel — booking flow ships in Phase 2.",
            icon: Package,
          },
          {
            href: "/track",
            label: "Track a Parcel",
            description: "Check a shipment status with a Tracking ID.",
            icon: Search,
          },
          {
            href: "/customer/parcels",
            label: "View All Parcels",
            description: "Full history with filters — endpoint pending Phase 2.",
            icon: Truck,
          },
        ]}
      />
    </div>
  );
}

export default function CustomerDashboardPage() {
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
      <CustomerDashboardContent />
    </Suspense>
  );
}
