"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ChevronRight,
  CircleCheck,
  Clock,
  Package,
  PackageOpen,
  RefreshCw,
  Truck,
} from "lucide-react";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { parseDashboardData, type DashboardData } from "@/lib/dashboard-display";
import {
  formatDhakaDate,
  parcelDetailHref,
  type ParcelSummaryItem,
} from "@/lib/parcel-display";
import { branchDisplayName, type PublicBranch } from "@/lib/user-display";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { SummaryCard } from "@/components/dashboard/summary-card";
import {
  ParcelStatusBadge,
  PaymentStatusBadge,
} from "@/components/parcel/status-badges";

type PanelState =
  | { phase: "loading" }
  | { phase: "error"; message: string; requestId?: string }
  | { phase: "ready"; data: DashboardData };

interface PanelFailure {
  message: string;
  requestId?: string;
}

const describeFailure = (error: unknown): PanelFailure => {
  if (error instanceof ApiClientError) {
    if (error.status === 401) {
      return { message: "Your session has expired. Please sign in again." };
    }
    if (error.status === 403) {
      return {
        message: "Your account is not active, so your dashboard can't be shown.",
      };
    }
    return { message: error.message, requestId: error.requestId };
  }
  return {
    message: "Couldn't reach the server. Check your connection and try again.",
  };
};

const CardsSkeleton = () => (
  <>
    {[0, 1, 2, 3].map((index) => (
      <div
        key={index}
        className="h-28 animate-pulse rounded-xl bg-muted"
        aria-hidden
      />
    ))}
  </>
);

const RecentSkeleton = () => (
  <div className="mt-4 space-y-2" aria-hidden>
    {[0, 1, 2].map((index) => (
      <div key={index} className="h-16 animate-pulse rounded-xl bg-muted" />
    ))}
  </div>
);

/**
 * Live dashboard body: summary cards + recent parcels, fed by a single
 * `GET /api/v1/parcels/dashboard` request (the branch list only enriches
 * destination labels and may fail without breaking the section). Counts
 * come from the API's own status grouping — nothing is fabricated here,
 * and a malformed payload renders the error state instead of numbers.
 */
export function CustomerDashboardPanels() {
  const [state, setState] = useState<PanelState>({ phase: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [branches, setBranches] = useState<PublicBranch[]>([]);

  useEffect(() => {
    let active = true;

    Promise.all([
      apiFetch<unknown>("/api/v1/parcels/dashboard"),
      apiFetch<PublicBranch[]>("/api/v1/public/branches").catch(() => null),
    ])
      .then(([dashboard, branchList]) => {
        if (!active) return;
        setState({ phase: "ready", data: parseDashboardData(dashboard) });
        if (branchList) setBranches(branchList);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setState({ phase: "error", ...describeFailure(error) });
      });

    return () => {
      active = false;
    };
  }, [attempt]);

  // Retry resets to loading here (not in the effect — setState in an
  // effect body would cascade renders) and re-runs the fetch via `attempt`.
  const retry = () => {
    setState({ phase: "loading" });
    setAttempt((value) => value + 1);
  };

  if (state.phase === "error") {
    return (
      <Alert variant="destructive">
        <AlertTitle>Dashboard unavailable</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center gap-3">
          <span>{state.message}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={retry}
          >
            <RefreshCw aria-hidden className="size-3.5" />
            Try again
          </Button>
          {state.requestId ? (
            <span className="w-full text-xs opacity-80">
              Reference: {state.requestId}
            </span>
          ) : null}
        </AlertDescription>
      </Alert>
    );
  }

  if (state.phase === "loading") {
    return (
      <>
        <section
          aria-label="Parcel summary"
          aria-busy="true"
          className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          <CardsSkeleton />
        </section>
        <section
          aria-label="Recent parcels"
          aria-busy="true"
          className="rounded-xl bg-card p-5 ring-1 ring-foreground/10 sm:p-6"
        >
          <RecentSkeleton />
        </section>
      </>
    );
  }

  const { summary, recent } = state.data;
  const branchById = new Map(
    branches.map((branch) => [branch.id ?? branch._id ?? "", branch]),
  );

  return (
    <>
      <section
        aria-label="Parcel summary"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <SummaryCard
          label="Total Parcels"
          icon={Package}
          value={summary.total}
          hint="All bookings, including cancelled"
        />
        <SummaryCard
          label="Pending"
          icon={Clock}
          value={summary.pending}
          hint="Booked, at origin, or awaiting retry"
        />
        <SummaryCard
          label="In Transit"
          icon={Truck}
          value={summary.inTransit}
          hint="Between branches or out for delivery"
        />
        <SummaryCard
          label="Delivered"
          icon={CircleCheck}
          value={summary.delivered}
          hint="Successfully delivered"
        />
      </section>

      <section
        aria-label="Recent parcels"
        className="rounded-xl bg-card p-5 ring-1 ring-foreground/10 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold tracking-tight">
              Recent parcels
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Your latest bookings, newest first.
            </p>
          </div>
          <Link
            href="/customer/parcels"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            View all parcels
          </Link>
        </div>

        {recent.length === 0 ? (
          <div className="mt-4 rounded-xl border bg-muted/40 p-8 text-center">
            <PackageOpen
              aria-hidden
              className="mx-auto size-6 text-muted-foreground"
            />
            <p className="mt-3 text-sm font-medium">
              You haven&apos;t booked a parcel yet
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Your bookings will appear here once you send one.
            </p>
            <div className="mt-4">
              <Link
                href="/customer/book"
                className={buttonVariants({ size: "sm" })}
              >
                Book a parcel
              </Link>
            </div>
          </div>
        ) : (
          <ul className="mt-4 space-y-2">
            {recent.map((item: ParcelSummaryItem) => {
              const destination = branchById.get(item.destinationBranchId);
              return (
                <li key={item.id}>
                  <Link
                    href={parcelDetailHref(item.id)}
                    className="flex items-center gap-3 rounded-xl border bg-muted/40 p-4 transition-colors hover:bg-muted/70"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-mono text-sm font-medium break-all">
                          {item.trackingId}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {formatDhakaDate(item.createdAt) ?? "—"}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-sm text-muted-foreground">
                        To {destination ? branchDisplayName(destination) : "—"}
                        {destination?.district
                          ? ` · ${destination.district}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                      <ParcelStatusBadge status={item.status} />
                      <PaymentStatusBadge status={item.paymentStatus} />
                    </div>
                    <ChevronRight
                      aria-hidden
                      className="hidden size-4 shrink-0 text-muted-foreground sm:block"
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
