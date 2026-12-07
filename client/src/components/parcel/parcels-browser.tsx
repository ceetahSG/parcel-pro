"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  PackageOpen,
  RefreshCw,
} from "lucide-react";
import { ApiClientError, apiFetch, apiFetchWithMeta } from "@/lib/api-client";
import {
  PARCEL_STATUS_LABELS,
  buildParcelsHref,
  buildParcelsQuery,
  formatDhakaDate,
  parcelDetailHref,
  parseParcelsSearchParams,
  type ParcelListMeta,
  type ParcelSummaryItem,
} from "@/lib/parcel-display";
import { branchDisplayName, type PublicBranch } from "@/lib/user-display";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ParcelStatusBadge,
  PaymentStatusBadge,
} from "@/components/parcel/status-badges";
import { cn } from "cn";

interface ListFailure {
  message: string;
  requestId?: string;
}

const describeListFailure = (error: unknown): ListFailure => {
  if (error instanceof ApiClientError) {
    if (error.status === 401) {
      return { message: "Your session has expired. Please sign in again." };
    }
    if (error.status === 403) {
      return {
        message: "Your account is not active, so your parcels can't be shown.",
      };
    }
    return { message: error.message, requestId: error.requestId };
  }
  return {
    message: "Couldn't reach the server. Check your connection and try again.",
  };
};

/**
 * Customer parcel list: status filter, pagination and loading/empty/error
 * states. The URL is the source of truth for page/status so links and the
 * back button behave; the API enforces owner scoping regardless.
 */
export function ParcelsBrowser() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { page, status } = parseParcelsSearchParams(
    (name) => searchParams.get(name) ?? undefined,
  );

  const [branches, setBranches] = useState<PublicBranch[]>([]);
  const [attempt, setAttempt] = useState(0);
  // State is keyed to the request: when page/status/attempt change the key
  // no longer matches, so the UI shows loading until the effect's async
  // callback commits the new result (no sync setState inside the effect).
  const requestKey = `${page}|${status ?? ""}|${attempt}`;
  const [state, setState] = useState<{
    key: string;
    loading: boolean;
    items: ParcelSummaryItem[];
    meta: ParcelListMeta | null;
    failure: ListFailure | null;
  }>({
    key: requestKey,
    loading: true,
    items: [],
    meta: null,
    failure: null,
  });

  useEffect(() => {
    const controller = new AbortController();

    // The branch lookup only enriches the destination label — a failure
    // there degrades the label, it never blocks the list itself.
    void Promise.allSettled([
      apiFetchWithMeta<ParcelSummaryItem[]>(
        `/api/v1/parcels${buildParcelsQuery({ page, status })}`,
        { signal: controller.signal },
      ),
      apiFetch<PublicBranch[]>("/api/v1/public/branches", {
        signal: controller.signal,
      }),
    ]).then(([listResult, branchesResult]) => {
      if (controller.signal.aborted) return;
      if (branchesResult.status === "fulfilled") {
        setBranches(branchesResult.value);
      }
      if (listResult.status === "fulfilled") {
        setState({
          key: requestKey,
          loading: false,
          items: listResult.value.data,
          meta: (listResult.value.meta as unknown as ParcelListMeta) ?? null,
          failure: null,
        });
      } else {
        setState({
          key: requestKey,
          loading: false,
          items: [],
          meta: null,
          failure: describeListFailure(listResult.reason),
        });
      }
    });

    return () => controller.abort();
  }, [page, status, requestKey]);

  const loading = state.key !== requestKey || state.loading;
  const { items, meta, failure } = state;

  const navigate = (next: { page?: number; status?: string }) => {
    router.push(buildParcelsHref(pathname, next));
  };

  const branchById = new Map(
    branches.map((branch) => [branch.id ?? branch._id ?? "", branch]),
  );

  const statusOptions = Object.entries(PARCEL_STATUS_LABELS);

  return (
    <div className="space-y-4">
      {/* Status filter */}
      <div
        role="group"
        aria-label="Filter parcels by status"
        className="flex flex-wrap gap-1.5"
      >
        <FilterChip
          active={!status}
          onClick={() => navigate({ page: 1 })}
          label="All"
        />
        {statusOptions.map(([value, label]) => (
          <FilterChip
            key={value}
            active={status === value}
            onClick={() => navigate({ page: 1, status: value })}
            label={label}
          />
        ))}
      </div>

      {loading ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading parcels">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-20 w-full rounded-xl" />
          ))}
        </div>
      ) : failure ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t load your parcels</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>{failure.message}</p>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 font-medium underline underline-offset-2"
              onClick={() => setAttempt((n) => n + 1)}
            >
              <RefreshCw aria-hidden className="size-3.5" />
              Try again
            </button>
            {failure.requestId && (
              <p className="text-xs opacity-80">
                Reference: {failure.requestId}
              </p>
            )}
          </AlertDescription>
        </Alert>
      ) : items.length === 0 ? (
        <div className="rounded-xl border bg-muted/40 p-8 text-center">
          <PackageOpen
            aria-hidden
            className="mx-auto size-6 text-muted-foreground"
          />
          <p className="mt-3 text-sm font-medium">
            {status
              ? `No parcels ${PARCEL_STATUS_LABELS[status].toLowerCase()}`
              : "You haven't booked a parcel yet"}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {status
              ? "Try another status, or clear the filter to see everything."
              : "Your bookings will appear here once you send one."}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {status && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate({ page: 1 })}
              >
                Clear filter
              </Button>
            )}
            <Link
              href="/customer/book"
              className={buttonVariants({ size: "sm" })}
            >
              Book a parcel
            </Link>
          </div>
        </div>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => {
            const destination = branchById.get(item.destinationBranchId);
            return (
              <li key={item.id}>
                <Link
                  href={parcelDetailHref(item.id)}
                  className="flex items-center gap-3 rounded-xl border bg-card p-4 shadow-xs transition-colors hover:bg-muted/50"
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
                      {destination?.district ? ` · ${destination.district}` : ""}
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

      {/* Pagination */}
      {!loading && !failure && meta && meta.total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            Page {meta.page} of {meta.totalPages} · {meta.total}{" "}
            {meta.total === 1 ? "parcel" : "parcels"}
            {status ? ` · ${PARCEL_STATUS_LABELS[status]}` : ""}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => navigate({ page: page - 1, status })}
            >
              <ChevronLeft aria-hidden className="size-3.5" />
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= meta.totalPages}
              onClick={() => navigate({ page: page + 1, status })}
            >
              Next
              <ChevronRight aria-hidden className="size-3.5" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function FilterChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
}
