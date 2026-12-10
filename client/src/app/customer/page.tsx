import { Suspense } from "react";
import type { Metadata } from "next";
import { Package, Search, Truck } from "lucide-react";
import { CustomerDashboardPanels } from "@/components/dashboard/customer-dashboard-panels";
import { QuickActions } from "@/components/dashboard/quick-actions";
import { Badge } from "@/components/ui/badge";
import { requireServerAuth } from "@/lib/auth-server";
import { roleLabel } from "@/lib/auth-types";
import { firstName } from "@/lib/user-display";

export const metadata: Metadata = {
  title: "Customer Dashboard",
};

async function CustomerDashboardContent() {
  const { user } = await requireServerAuth(["CUSTOMER"]);

  return (
    <div className="space-y-6">
      <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold tracking-tight">
              Welcome back, {firstName(user.name)}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              An overview of your parcels, plus shortcuts to the things you do most.
            </p>
          </div>
          <Badge variant="secondary">{roleLabel(user.role)}</Badge>
        </div>
      </section>

      {/* Live summary cards + recent parcels (docs/api-design.md §5.19). */}
      <CustomerDashboardPanels />

      <QuickActions
        actions={[
          {
            href: "/customer/book",
            label: "Book a Parcel",
            description: "Send a new parcel with a live delivery charge.",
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
            description: "Full history with status filters and pagination.",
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
